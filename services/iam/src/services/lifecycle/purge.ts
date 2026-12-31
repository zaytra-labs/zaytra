import { instantParam } from "@zaytra/drizzle-query";
import type { CommandApplicationFact } from "@zaytra/event-contracts";
import { sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/db/database.js";
import type { Kernel } from "../../kernel/Kernel.js";
import type { Target } from "./contracts.js";
import type { Fact } from "./transitions.js";
import { table } from "../../repositories/lifecycle/states.js";
import { compactReceipts } from "../../repositories/lifecycle/receipts.js";

export type Job = Target & { requestId: string; generation: number };
export type Phase = "claim" | "release" | "finish";
export type PurgeStep = { job: Job; phase: Phase; purgeId: string };
export type PhaseResult = {
  waiting?: true;
  projects: string[];
  applications?: CommandApplicationFact[];
  // The queued release is a child. Publications use the parent identity and original scope.
  publication?: { commandId: string; organizationId: string };
  fact?: Fact;
};

// Each scan reads open deletion requests, never event payloads. Repeated dispatch of
// an interrupted claim recovers the same command, including across scheduler replicas.
export async function dueRequests(db: Database, after?: string) {
  const result = await db.execute<Omit<Job, "projectId"> & { projectId: string | null }>(sql`
    SELECT * FROM (
      SELECT o.id AS "organizationId",NULL::uuid AS "projectId",
        o.request_id AS "requestId",o.lifecycle_generation AS generation
      FROM iam.organization o
      WHERE o.request_id IS NOT NULL AND o.purge_deadline_at<=statement_timestamp()
        AND NOT EXISTS (SELECT FROM iam.project p WHERE p.organization_id=o.id
          AND p.lifecycle_state='PURGING' AND p.request_id IS DISTINCT FROM o.request_id)
      UNION ALL
      SELECT p.organization_id,p.id,p.request_id,p.lifecycle_generation
      FROM iam.project p JOIN iam.organization o ON o.id=p.organization_id
      WHERE p.request_id IS NOT NULL AND p.purge_deadline_at<=statement_timestamp() AND o.lifecycle_state<>'PURGING'
        AND (p.lifecycle_state='PURGING' OR o.purge_deadline_at IS NULL
          OR o.purge_deadline_at>statement_timestamp())
    ) due
    ${after ? sql`WHERE "requestId">${after}` : sql.empty()}
    ORDER BY "requestId" LIMIT 100`);
  return result.rows.map(({ organizationId, projectId, requestId, generation }): Job => ({
    organizationId,
    ...(projectId ? { projectId } : {}),
    requestId,
    generation,
  }));
}

async function lockJob(db: Database, job: Job, phase: Phase) {
  const { organizationId, projectId } = job;
  const parent = (
    await db.execute<{ state: string; due: boolean }>(sql`
    SELECT lifecycle_state AS state,purge_deadline_at<=clock_timestamp() AS due
    FROM iam.organization WHERE id=${organizationId} FOR UPDATE`)
  ).rows[0];
  if (!parent || parent.state === "PURGED") {
    return false;
  }
  if (projectId && (parent.state === "PURGING" || (phase === "claim" && parent.due))) {
    return false;
  }
  const [target] = (
    await db.execute<{
      state: string;
      request: string;
      generation: number;
      due: boolean;
    }>(sql`
    SELECT lifecycle_state AS state,request_id AS request,lifecycle_generation AS generation,
      purge_deadline_at<=clock_timestamp() AS due FROM ${table(job)}
    WHERE id=${projectId ?? organizationId}
    ${projectId ? sql`AND organization_id=${organizationId}` : sql.empty()}
    FOR UPDATE`)
  ).rows;
  return (
    !!target &&
    target.due &&
    target.request === job.requestId &&
    target.generation === job.generation &&
    target.state === (phase === "claim" ? "PENDING_DELETION" : "PURGING")
  );
}

async function requireEffects(db: Database, { job, phase, purgeId }: PurgeStep) {
  const [claim] = (
    await db.execute<{ projects: string[] }>(sql`
    SELECT projects FROM iam.purge_claim WHERE command_id=${purgeId} AND request_id=${job.requestId}
    FOR UPDATE`)
  ).rows;
  if (!claim) {
    throw Error("Purge claim mismatch");
  }
  const required =
    phase === "release"
      ? [
          ...claim.projects.flatMap((id) => ["close:" + id, "unlink:" + id]),
          ...(job.projectId ? [] : ["logos", "closeOrganization", "unlinkOrganization"]),
        ]
      : [...claim.projects.map((id) => "deleted:" + id), ...(job.projectId ? [] : ["purged"])];
  const accepted = await db.execute<{ name: string }>(sql`
    SELECT operation AS name FROM iam.command_result
    WHERE command_id=${purgeId} AND result->'value'='true'::jsonb`);
  const receipts = new Set(accepted.rows.map((row) => row.name));
  if (required.some((name) => !receipts.has("effect:" + name))) {
    throw Error("Unconfirmed purge effect");
  }
  return claim.projects;
}

export async function purgeStep(kernel: Kernel, input: PurgeStep): Promise<PhaseResult | null> {
  const { job, phase, purgeId } = input;
  const { organizationId, projectId } = job;
  const repo = kernel.repository;
  const db = repo.txManager.getConnection();
  if (!(await lockJob(db, job, phase))) {
    // A fresh parent generation may be resuming a durable claim after release.
    if (phase !== "claim") {
      return null;
    }
    const [claim] = (
      await db.execute<{ projects: string[] }>(sql`
      SELECT c.projects FROM iam.purge_claim c JOIN ${table(job)} t ON t.request_id=c.request_id
      WHERE c.request_id=${job.requestId} AND c.command_id=${purgeId}
        ${
          projectId
            ? sql`AND t.organization_id=${organizationId}
          AND c.projects=ARRAY[t.id] AND NOT EXISTS (
            SELECT FROM iam.organization o WHERE o.id=t.organization_id AND o.request_id=c.request_id
          )`
            : sql.empty()
        }
        AND t.id=${projectId ?? organizationId} AND t.lifecycle_state='PURGING'
        AND t.lifecycle_generation=${job.generation}`)
    ).rows;
    return claim ? { projects: claim.projects } : null;
  }

  if (phase === "claim") {
    const projects = (
      await db.execute<{ id: string; state: string; provisioning: boolean }>(sql`
      SELECT id,lifecycle_state AS state,provisioning FROM iam.project
      WHERE organization_id=${organizationId} AND (deleted_at IS NULL OR lifecycle_state='PURGING')
      ${projectId ? sql`AND id=${projectId}` : sql.empty()}
      ORDER BY id FOR UPDATE`)
    ).rows;
    // A reserved project may still confirm or compensate behind the parent
    // cutoff. Its worker needs the parent to remain recoverable until then.
    if (projects.some((p) => p.state === "PURGING" || p.provisioning)) {
      return { projects: [], waiting: true };
    }
    await db.execute(sql`UPDATE ${table(job)} SET lifecycle_state='PURGING'
      WHERE id=${projectId ?? organizationId}`);
    const ids = projects.map((p) => p.id);
    await db.execute(sql`INSERT INTO iam.purge_claim(request_id,command_id,projects)
      VALUES (${job.requestId},${purgeId},${sql.param(ids)}::uuid[])`);
    return { projects: ids };
  }

  const expected = await requireEffects(db, input);
  if (phase === "finish") {
    await compactReceipts(db, job);
    // A project is terminal only when its deletion was published and its old
    // command keys return terminal outcomes. Never advance an earlier child purge.
    if (!projectId && expected.length) {
      const children = await db.execute(sql`
        UPDATE iam.project SET lifecycle_state='PURGED',lifecycle_generation=lifecycle_generation+1,
          holds='{}',request_id=NULL,cutoff_at=NULL,purge_deadline_at=NULL
        WHERE organization_id=${organizationId} AND id=ANY(${sql.param(expected)}::uuid[])
          AND lifecycle_state='PURGING' AND deleted_at IS NOT NULL AND request_id=${job.requestId}
        RETURNING id`);
      if (children.rows.length !== expected.length) {
        throw Error("Incomplete child settlement");
      }
    }
    await db.execute(sql`DELETE FROM iam.purge_claim WHERE request_id=${job.requestId}`);
    const finished = await db.execute(sql`
      UPDATE ${table(job)} SET lifecycle_state='PURGED',lifecycle_generation=lifecycle_generation+1,
        holds='{}',request_id=NULL,cutoff_at=NULL,purge_deadline_at=NULL
      WHERE id=${projectId ?? organizationId} AND deleted_at IS NOT NULL RETURNING id`);
    if (finished.rows.length !== 1) {
      throw Error("Purge release is incomplete");
    }
    return { projects: [] };
  }

  // The parent lock is always first. An independent project claim fences the parent,
  // and a parent claim prevents children from starting cleanup or restoring.
  const application = await repo.commandResults.application(
    { type: projectId ? "Project" : "Organization", id: projectId ?? organizationId },
    [0],
    projectId ? "project:" + projectId : "purge",
  );
  const at = application.appliedAt;
  if (!projectId && !(await repo.organization.delete(organizationId, at))) {
    throw Error("Missing organization purge claim");
  }
  const projects = projectId
    ? await repo.project.close(organizationId, at, projectId)
    : await repo.project.closeForOrganization(organizationId, at);
  if (
    (projectId && projects.length !== 1) ||
    projects.length !== expected.length ||
    projects.some((id, i) => expected[i] !== id)
  ) {
    throw Error("Purge project set changed");
  }
  const applications: CommandApplicationFact[] = [];
  for (const id of projects) {
    applications.push(
      projectId
        ? application
        : await repo.commandResults.application({ type: "Project", id }, [0], "project:" + id),
    );
  }
  const publication = { commandId: purgeId, organizationId };
  if (projectId) {
    return { projects, applications, publication };
  }
  if (projects.length) {
    // The parent claim supersedes any unclaimed child request. Keep its exact
    // identity on all released children until the parent's publications settle.
    await db.execute(sql`
      UPDATE iam.project p SET lifecycle_state='PURGING',
        request_id=o.request_id,cutoff_at=o.cutoff_at,purge_deadline_at=o.purge_deadline_at
      FROM iam.organization o WHERE o.id=${organizationId} AND p.organization_id=o.id
        AND p.id=ANY(${sql.param(projects)}::uuid[])`);
  }
  await db.execute(sql`DELETE FROM iam.transfer_proposal WHERE organization_id=${organizationId}`);
  await db.execute(sql`DELETE FROM iam.role WHERE organization_id=${organizationId}`);
  await db.execute(
    sql`DELETE FROM iam.organization_member WHERE organization_id=${organizationId}`,
  );
  await db.execute(sql`UPDATE iam.organization SET logo_id=NULL,logo_attachment_id=NULL,
    display_name=name,updated_at=${instantParam(application.appliedAt)},deleted_at=${instantParam(application.appliedAt)}
    WHERE id=${organizationId}`);
  const fact: Fact = {
    command: "purge",
    application,
    source: "SYSTEM",
    actor: "iam",
    organizationId,
    event: {
      eventType: "organization.purged",
      payload: {
        organizationId,
        requestId: job.requestId,
        lifecycleGeneration: job.generation + 1,
        purgedAt: application.appliedAt,
      },
    },
  };
  return { projects, applications, fact, publication };
}
