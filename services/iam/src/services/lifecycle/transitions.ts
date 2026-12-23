import { sql } from "drizzle-orm";
import { iamTags, InvalidationScope } from "@zaytra/cache";
import type { CommandApplicationFact, EventEmitInput } from "@zaytra/event-contracts";
import { randomUUID } from "node:crypto";
import type { Kernel } from "../../kernel/Kernel.js";
import { organizationGate } from "../../authorization/operationAccess.js";
import { mutationPolicies } from "../../workflows/mutationPolicies.js";
import { commandAuthorization } from "../commandAuthorization.js";
import {
  billingService,
  capability,
  type Change,
  type LifecycleInput,
  type LifecycleResult,
} from "./contracts.js";
import { authorize, operatorProfile } from "../../repositories/user/operatorAccess.js";
import { lockResource, table } from "../../repositories/lifecycle/states.js";

type OrganizationEvent =
  | "organization.holdChanged"
  | "organization.deletionRequested"
  | "organization.restored"
  | "organization.purged";
type Event = {
  [K in OrganizationEvent]: Pick<EventEmitInput<K>, "eventType" | "payload">;
}[OrganizationEvent];

export type Fact = {
  command: Change["kind"] | "purge";
  application: CommandApplicationFact;
  actor: string;
  source: "OPERATOR" | "TENANT" | "SYSTEM";
  role?: string;
  epoch?: number;
  organizationId: string;
  projectId?: string;
  event?: Event;
};
export type Decision = { result: LifecycleResult; fact?: Fact };

// Human authority is checked again inside the IAM step. No operation accepts a hold source.
async function authorizeChange(kernel: Kernel, { authority, change }: LifecycleInput) {
  const db = kernel.repository.txManager.getConnection();
  if (authority.kind === "integration") {
    return (
      !change.projectId &&
      (change.kind === "setHold" || change.kind === "clearHold") &&
      !!authority.service &&
      authority.service === billingService()
    );
  }
  if (authority.kind === "operator") {
    await authorize(db, authority, capability(change));
    return true;
  }
  if (
    change.kind !== "delete" ||
    authority.organizationId !== change.organizationId ||
    authority.projectId ||
    authority.mode !== "TENANT" ||
    !(await kernel.applicationTokenValidation.verifyWorkflowGrant(authority))
  ) {
    return false;
  }
  const { organizationId, projectId } = change;
  const actorId = authority.subject;
  const policy = projectId ? mutationPolicies.projectDelete : mutationPolicies.organizationDelete;
  const decision = await commandAuthorization(
    kernel.repository,
    {
      organizationId,
      actorId,
      gates: [
        organizationGate(
          organizationId,
          policy.resource,
          policy.action,
          0,
          projectId ? "member" : "owner",
        ),
      ],
      // This operation is authorized at organization scope. Lock and classify
      // the child below, including independently held and pending projects.
      pairs: [],
    },
    "organization",
  );
  if (decision.kind !== "ready") {
    const [closed] = (
      await db.execute<{ state: string }>(sql`
      SELECT o.lifecycle_state AS state FROM iam.organization o
      JOIN iam.organization_member m ON m.organization_id=o.id AND m.user_id=${actorId}
      WHERE o.id=${organizationId} AND o.deleted_at IS NULL
        AND (o.suspended OR o.lifecycle_state='PENDING_DELETION'
          OR EXISTS (SELECT FROM iam.instance_settings WHERE maintenance))`)
    ).rows;
    if (closed) {
      return "TENANT_SUSPENDED";
    }
    return false;
  }
  if (projectId) {
    return true;
  }
  const verified = await db.execute(sql`
    SELECT FROM iam.platform_identity WHERE id=${actorId}
    AND status='active' AND email_verified AND NOT synthetic_email`);
  return !!verified.rows.length;
}

export async function transition(kernel: Kernel, input: LifecycleInput): Promise<Decision> {
  const { change, authority } = input;
  const { organizationId, projectId } = change;
  const db = kernel.repository.txManager.getConnection();
  const authorized = await authorizeChange(kernel, input);
  if (authorized !== true) {
    return {
      result: { error: authorized === "TENANT_SUSPENDED" ? "TENANT_SUSPENDED" : "FORBIDDEN" },
    };
  }
  const parent = await lockResource(db, { organizationId });
  if (!parent || parent.state === "PURGING") {
    return { result: { error: "NOT_FOUND" } };
  }
  if (projectId && parent.state !== "ACTIVE") {
    return { result: { error: "PARENT_CLOSED" } };
  }
  const target = projectId ? await lockResource(db, change) : parent;
  if (!target || target.state === "PURGING") {
    return { result: { error: "NOT_FOUND" } };
  }
  if (authority.kind === "tenant" && (parent.suspended || target.suspended)) {
    return { result: { error: "TENANT_SUSPENDED" } };
  }
  if (change.kind === "delete") {
    if ((!projectId || authority.kind === "operator") && change.handle !== target.name) {
      return { result: { error: "INVALID_HANDLE" } };
    }
    if (target.state === "PENDING_DELETION") {
      return { result: { error: "ALREADY_PENDING" } };
    }
  }
  if (
    change.kind === "restore" &&
    (target.state !== "PENDING_DELETION" || change.requestId !== target.requestId)
  ) {
    return { result: { error: "NOT_PENDING" } };
  }

  const profile =
    authority.kind === "operator" ? await operatorProfile(db, authority.subject) : null;
  if (authority.kind === "operator" && !profile) {
    throw Error("OPERATOR_ACCESS_DENIED");
  }
  const actor = authority.kind === "integration" ? authority.service : authority.subject;
  const source = authority.kind === "integration" ? "SYSTEM" : authority.mode;
  const stamp = () =>
    kernel.repository.commandResults.application(
      { type: projectId ? "Project" : "Organization", id: target.id },
      [0],
      "lifecycle",
    );
  const applied = (
    application: CommandApplicationFact,
    result: LifecycleResult,
    event?: Event,
  ): Decision => {
    InvalidationScope.touch(
      iamTags.org(organizationId),
      iamTags.organizationProjects(organizationId),
    );
    if (projectId) {
      InvalidationScope.touch(iamTags.project(projectId), iamTags.projectName(target.name));
    }
    return {
      result,
      fact: {
        application,
        organizationId,
        projectId,
        actor,
        source,
        command: change.kind,
        event,
        ...(profile ? { role: profile.role, epoch: profile.epoch } : {}),
      },
    };
  };

  if (change.kind === "setHold" || change.kind === "clearHold") {
    const layer = authority.kind === "integration" ? "BILLING" : "OPERATOR";
    const previous = target.holds[layer];
    const active = change.kind === "setHold";
    const inherited = !!projectId && parent.suspended;
    if ((previous?.active ?? false) === active) {
      return {
        result: {
          changed: false,
          generation: previous?.generation ?? 0,
          source: layer,
          active,
          effectiveSuspended: inherited || target.suspended,
        },
      };
    }
    const application = await stamp();
    const generation = (previous?.generation ?? 0) + 1;
    const changedAt = application.appliedAt;
    const record = {
      active,
      generation,
      actor,
      reason: change.reason,
      changedAt,
      ...(change.kind === "setHold" && change.externalRef
        ? { externalRef: change.externalRef }
        : {}),
    };
    const [row] = (
      await db.execute<{ suspended: boolean }>(sql`
      UPDATE ${table(change)} SET holds=holds || ${JSON.stringify({ [layer]: record })}::jsonb,
        resumed_at=CASE WHEN ${active} THEN resumed_at ELSE ${changedAt}::timestamptz END,
        updated_at=${changedAt} WHERE id=${target.id} RETURNING suspended`)
    ).rows;
    const effectiveSuspended = inherited || row.suspended;
    return applied(
      application,
      { changed: true, source: layer, active, generation, effectiveSuspended },
      projectId
        ? undefined
        : {
            eventType: "organization.holdChanged",
            payload: {
              organizationId,
              source: layer,
              active,
              effectiveSuspended,
              reason: change.reason,
              generation,
              changedAt,
            },
          },
    );
  }
  const lifecycleGeneration = target.generation + 1;
  if (change.kind === "delete") {
    const requestId = randomUUID();
    const owner = !projectId
      ? (
          await db.execute<{ userId: string }>(sql`
      SELECT user_id AS "userId" FROM iam.organization_member
      WHERE organization_id=${organizationId} AND is_owner FOR SHARE`)
        ).rows[0]
      : undefined;
    if (!projectId && !owner) {
      throw Error("Missing organization owner");
    }
    const application = await stamp();
    const cutoffAt = application.appliedAt;
    const [row] = (
      await db.execute<{ deadline: string }>(sql`
      UPDATE ${table(change)} SET lifecycle_state='PENDING_DELETION',
        request_id=${requestId},lifecycle_generation=${lifecycleGeneration},
        cutoff_at=${cutoffAt},updated_at=${cutoffAt},
        purge_deadline_at=${cutoffAt}::timestamptz + interval '720 hours'
      WHERE id=${target.id} RETURNING
        to_char(purge_deadline_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS deadline`)
    ).rows;
    const request = { requestId, lifecycleGeneration, cutoffAt, purgeDeadlineAt: row.deadline };
    return applied(
      application,
      { ...request, state: "PENDING_DELETION" },
      projectId
        ? undefined
        : {
            eventType: "organization.deletionRequested",
            payload: { ...request, organizationId, ownerUserId: owner!.userId },
          },
    );
  }
  if (!target.withinRecovery) {
    return { result: { error: "EXPIRED" } };
  }
  const application = await stamp();
  const restoredAt = application.appliedAt;
  // Compare the same PostgreSQL instant used by the fact. JS dates would lose microseconds.
  const restored = await db.execute(sql`
    UPDATE ${table(change)} SET lifecycle_state='ACTIVE',lifecycle_generation=${lifecycleGeneration},
      request_id=NULL,cutoff_at=NULL,purge_deadline_at=NULL,resumed_at=${restoredAt},updated_at=${restoredAt}
    WHERE id=${target.id} AND purge_deadline_at>${restoredAt} RETURNING id`);
  if (!restored.rows.length) {
    return { result: { error: "EXPIRED" } };
  }
  return applied(
    application,
    {
      state: "ACTIVE",
      lifecycleGeneration,
      requestId: change.requestId,
      effectiveSuspended: target.suspended || parent.suspended,
    },
    projectId
      ? undefined
      : {
          eventType: "organization.restored",
          payload: { organizationId, requestId: change.requestId, lifecycleGeneration, restoredAt },
        },
  );
}
