import { projectDomainId } from "../../authorization/accessScope.js";
import {
  provisionedOrganization,
  readyOrganization,
} from "../organization/organizationReadiness.js";
import {
  Cacheable,
  getCache,
  iamTags,
  InvalidationScope,
  type CacheableOptions,
} from "@zaytra/cache";
import { projectByName, projectConnection } from "../../cache/queries.js";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { IAM } from "@zaytra/broker-contracts";
import { organization, project, role, type Project, type NewProject } from "../models/index.js";
import { BaseRepository } from "../BaseRepository.js";
import { Transactional, ReadOnly } from "@zaytra/service-runtime";
import {
  createQuery,
  field,
  createRelayQuery,
  InvalidCursorError,
  type InferRelayInput,
  type PageInfo,
} from "@zaytra/drizzle-query";
import { decode as decodeCursor } from "@zaytra/drizzle-query/cursor";

export interface ProjectConnectionResult {
  edges: Array<{ cursor: string; nodeId: string }>;
  pageInfo: PageInfo;
  totalCount: number;
}

const maxProjectPageSize = 100;
const cursorTimestamp = z.iso.datetime({ offset: true });
const cursorProjectId = z.uuid();

export const projectRelayQuery = createRelayQuery(
  createQuery(project)
    .extend({
      parent: field(project.organizationId).innerJoin(createQuery(organization), organization.id),
    })
    .include(["id"])
    .maxLimit(maxProjectPageSize),
  {
    name: "iam.project",
    tieBreaker: "id",
    seekTransforms: {
      createdAt: {
        // Normalize the PostgreSQL offset without rounding the seek position to a JS Date.
        encode: (value) =>
          String(value)
            .replace(" ", "T")
            .replace(/([+-]\d\d)$/, "$1:00"),
        decode(value) {
          if (!cursorTimestamp.safeParse(value).success) {
            throw new InvalidCursorError("Invalid project cursor timestamp");
          }
          return value;
        },
      },
      id: {
        encode: (id) => id,
        decode(value) {
          if (!cursorProjectId.safeParse(value).success) {
            throw new InvalidCursorError("Invalid project cursor ID");
          }
          return value;
        },
      },
    },
  },
);

export type ProjectRelayInput = InferRelayInput<typeof projectRelayQuery>;

export type ProjectReadScope = { kind: "organization" } | { kind: "project"; projectId: string };
export type ProjectConnectionScope = ProjectReadScope | { kind: "none" };

const projectConnectionOrder: NonNullable<ProjectRelayInput["orderBy"]> = [
  { field: "createdAt", direction: "asc" },
];

/**
 * Validate the public Relay arguments, including cursor shape and sort metadata,
 * without issuing a database query or requiring a resolved tenant scope.
 */
export function validateProjectRelayInput({ first, last, after, before }: ProjectRelayInput): void {
  const size = first ?? last;
  if (
    size == null ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > maxProjectPageSize ||
    (first != null && last != null) ||
    (first != null && before != null) ||
    (last != null && after != null)
  ) {
    throw new InvalidCursorError(
      `Use first/after or last/before with a page size between 1 and ${maxProjectPageSize}`,
    );
  }

  const encoded = after ?? before;
  if (encoded == null) {
    return;
  }

  let cursor;
  try {
    cursor = decodeCursor(encoded);
  } catch (error) {
    throw new InvalidCursorError("Invalid project cursor", error);
  }
  const { name, tieBreaker } = projectRelayQuery.getConfig();
  const [order] = projectConnectionOrder;
  const [timestamp, id] = cursor.seek;
  if (
    cursor.type !== name ||
    cursor.seek.length !== 2 ||
    timestamp.field !== order.field ||
    timestamp.direction !== order.direction ||
    id.field !== tieBreaker ||
    id.direction !== order.direction ||
    !cursorTimestamp.safeParse(timestamp.value).success ||
    !cursorProjectId.safeParse(id.value).success
  ) {
    throw new InvalidCursorError("Invalid project cursor");
  }
}

/** Validate that a structurally valid cursor was issued for this effective set. */
export function validateProjectRelayScope(
  organizationId: string,
  scope: ProjectConnectionScope,
  args: ProjectRelayInput,
): void {
  projectRelayQuery.getSql(projectConnectionInput(organizationId, scope, args));
}

function invalidate(row: Pick<Project, "name" | "id" | "organizationId">, previousName?: string) {
  InvalidationScope.touch(
    iamTags.project(row.id),
    iamTags.projectName(row.name),
    ...(previousName
      ? [iamTags.projectName(previousName)]
      : [iamTags.organizationProjects(row.organizationId), iamTags.org(row.organizationId)]),
  );
}

// Readiness is independent of the public active/inactive status.
const provisionedProject = and(isNull(project.deletedAt), eq(project.provisioning, false));
const readyProject = and(
  provisionedProject,
  eq(project.lifecycleState, "ACTIVE"),
  eq(project.suspended, false),
);

export class ProjectRepository extends BaseRepository {
  /** Service publications and cleanup may outlive either resource. Verify the retained
   * ownership relation without turning that relationship into active membership. */
  async ownsWorkflowScope(organizationId: string, projectId?: string): Promise<boolean> {
    const query = this.connection.select({ id: organization.id }).from(organization);
    const rows = projectId
      ? await query
          .innerJoin(project, eq(project.organizationId, organization.id))
          .where(and(eq(organization.id, organizationId), eq(project.id, projectId)))
          .limit(1)
      : await query.where(eq(organization.id, organizationId)).limit(1);
    return rows.length === 1;
  }

  @ReadOnly()
  async isPurged(organizationId: string, projectId: string) {
    const [row] = await this.connection
      .select({ id: project.id })
      .from(project)
      .where(
        and(
          eq(project.organizationId, organizationId),
          eq(project.id, projectId),
          eq(project.lifecycleState, "PURGED"),
        ),
      );
    return !!row;
  }

  /** A missing row is not proof of deletion. */
  async entitlementTarget(target: string, projectIds: readonly string[]) {
    const [row] = await this.connection
      .select({
        provision: organization.provisionId,
        state: organization.lifecycleState,
        deleted: organization.deletedAt,
      })
      .from(organization)
      .where(eq(organization.id, target));
    if (!row) {
      return { status: "missing" } as const;
    }
    // A released claim can still be waiting on IAM publication. Operations
    // must keep its receipts until the terminal transition is committed.
    if (row.state === "PURGING") {
      return { status: "purging", provision: row.provision } as const;
    }
    if (row.deleted || row.state === "CANCELLED") {
      return {
        status: "closed",
        provision: row.provision,
        activated: row.state === "PURGED",
      } as const;
    }
    // A recoverable organization retains its assignment and can still reconcile terms.
    if (row.state !== "ACTIVE" && row.state !== "PENDING_DELETION") {
      return { status: "pending", provision: row.provision } as const;
    }
    const ids = [...new Set(projectIds)];
    if (ids.length) {
      const live = await this.connection
        .select({ id: project.id })
        .from(project)
        .where(
          and(eq(project.organizationId, target), inArray(project.id, ids), provisionedProject),
        );
      if (live.length !== ids.length) {
        return { status: "invalidProject" } as const;
      }
    }
    return { status: "active", provision: row.provision } as const;
  }

  /** Cleanup still needs the original tenant after project closure. */
  async mediaProjectOrganization(projectId: string) {
    const [row] = await this.connection
      .select({ organizationId: project.organizationId })
      .from(project)
      .where(eq(project.id, projectId))
      .limit(1);
    return row?.organizationId ?? null;
  }

  /** A closed project keeps its original owner for delayed audit deliveries. */
  async auditProjectIds(organizationId: string, ids: string[]) {
    if (!ids.length) {
      return [];
    }
    const rows = await this.connection
      .select({ id: project.id })
      .from(project)
      .where(and(eq(project.organizationId, organizationId), inArray(project.id, ids)));
    return rows.map((row) => row.id);
  }

  /** Serialize changes with organization deletion without locking sibling projects. */
  async lockOrganization(organizationId: string): Promise<boolean> {
    this.requireTransaction();
    const [org] = await this.connection
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, organizationId), readyOrganization))
      .for("share");
    return !!org;
  }

  /** The command already owns the parent lock. Acquire all dependent projects in one order. */
  async lockReadyProjects(organizationId: string, ids: readonly string[]) {
    this.requireTransaction();
    if (!ids.length) {
      return true;
    }
    const rows = await this.connection
      .select({ id: project.id })
      .from(project)
      .where(
        and(
          eq(project.organizationId, organizationId),
          inArray(project.id, [...ids]),
          readyProject,
        ),
      )
      .orderBy(project.id)
      .for("update");
    return rows.length === ids.length;
  }

  async lockProject(organizationId: string, id: string, mode: "share" | "update" = "update") {
    this.requireTransaction();
    if (!(await this.lockOrganization(organizationId))) {
      return null;
    }
    const [row] = await this.connection
      .select()
      .from(project)
      .where(and(eq(project.organizationId, organizationId), eq(project.id, id), readyProject))
      .for(mode);
    return row ?? null;
  }

  /** A role row alone cannot establish project ownership. */
  async lockDomain(organizationId: string, domain: string): Promise<boolean> {
    this.requireTransaction();
    if (domain === "org") {
      return this.lockOrganization(organizationId);
    }
    const id = projectDomainId(domain);
    return !!id && !!(await this.lockProject(organizationId, id, "share"));
  }

  /** Candidate keys only. Authorization must bind both IDs and the name again in its own snapshot. */
  findContextProject(name: string) {
    return this.lookupProjectKey(name, { cache: "no-store" });
  }

  @Cacheable(projectByName, (name: string) => name)
  private async lookupProjectKey(name: string, _options?: CacheableOptions) {
    return this.selectProjectKey(name);
  }

  private async selectProjectKey(name: string) {
    const [key] = await this.connection
      .select({ id: project.id, organizationId: project.organizationId })
      .from(project)
      .innerJoin(organization, eq(organization.id, project.organizationId))
      .where(and(eq(project.name, name), readyProject, readyOrganization));
    return key ?? null;
  }

  @ReadOnly()
  @Cacheable(projectByName, (name: string) => name)
  async findByName(name: string, _options?: CacheableOptions): Promise<IAM.ProjectIdentity | null> {
    // The name tag covers just the lookup of the project key. Read its identity
    // under the ID tag and reject a rename between the two reads.
    const key = await this.selectProjectKey(name);
    if (!key) {
      return null;
    }
    const identity = await this.findIdentityById(key);
    return identity?.name === name ? identity : null;
  }

  @ReadOnly()
  async findIdentityById(
    input: IAM.GetProjectByIdParams,
    purpose: "ordinary" | "realmSender" | "continuation" = "ordinary",
  ): Promise<IAM.ProjectIdentity | null> {
    // Delivery and preview need a live status check. Capture the dependency
    // before SQL even for misses, without caching the result of that check.
    await getCache().depend(iamTags.project(input.id.toLowerCase()));
    await getCache().depend(iamTags.org(input.organizationId));
    await getCache().depend(iamTags.instance("settings"));
    const [row] = await this.connection
      .select({
        id: project.id,
        organizationId: project.organizationId,
        name: project.name,
        displayName: project.displayName,
      })
      .from(project)
      .innerJoin(organization, eq(organization.id, project.organizationId))
      .where(
        and(
          eq(project.id, input.id),
          eq(project.organizationId, input.organizationId),
          input.activeOnly ? eq(project.status, "active") : undefined,
          purpose === "ordinary" ? readyProject : provisionedProject,
          purpose === "realmSender" ? eq(project.lifecycleState, "ACTIVE") : undefined,
          purpose === "continuation" ? provisionedOrganization : readyOrganization,
        ),
      );
    return row ?? null;
  }

  @ReadOnly()
  async getByIds(ids: readonly string[], organizationId: string): Promise<Project[]> {
    if (!ids.length) {
      return [];
    }
    const rows = await this.connection
      .select({ project })
      .from(project)
      .innerJoin(organization, eq(organization.id, project.organizationId))
      .where(
        and(
          inArray(project.id, [...ids]),
          eq(project.organizationId, organizationId),
          readyProject,
          readyOrganization,
        ),
      );
    return rows.map((row) => row.project);
  }

  @Transactional()
  async create(data: Omit<NewProject, "provisioning">) {
    const [created] = await this.connection
      .insert(project)
      .values({ ...data, provisioning: true })
      .onConflictDoNothing({
        target: project.name,
        where: isNull(project.deletedAt),
      })
      .returning();
    return created ?? null;
  }

  @Transactional()
  async isPending(organizationId: string, id: string) {
    if (!(await this.lockProvisionedParent(organizationId))) {
      return false;
    }
    const [row] = await this.connection
      .select({ id: project.id })
      .from(project)
      .where(
        and(
          eq(project.organizationId, organizationId),
          eq(project.id, id),
          eq(project.provisioning, true),
          isNull(project.deletedAt),
        ),
      );
    return !!row;
  }

  /** A reservation is an admission. Finishing or compensating it is allowed under a hold. */
  private async lockProvisionedParent(organizationId: string) {
    const rows = await this.connection
      .select({ id: organization.id })
      .from(organization)
      .where(
        and(
          eq(organization.id, organizationId),
          isNull(organization.deletedAt),
          inArray(organization.lifecycleState, ["ACTIVE", "PENDING_DELETION"]),
        ),
      )
      .for("share");
    return !!rows.length;
  }

  @Transactional()
  async finishProvisioning(organizationId: string, id: string): Promise<boolean> {
    if (!(await this.lockProvisionedParent(organizationId))) {
      return false;
    }
    const [ready] = await this.connection
      .update(project)
      .set({ provisioning: false })
      .where(
        and(
          eq(project.organizationId, organizationId),
          eq(project.id, id),
          eq(project.provisioning, true),
          isNull(project.deletedAt),
        ),
      )
      .returning({ id: project.id, organizationId: project.organizationId, name: project.name });
    if (!ready) {
      return false;
    }
    // Lookups by name and ID may have cached misses while Media was provisioning.
    invalidate(ready);
    return true;
  }

  @Transactional()
  async assertCancellable(organizationId: string, id: string) {
    if (!(await this.lockProvisionedParent(organizationId))) {
      return;
    }
    const [row] = await this.connection
      .select({ pending: project.provisioning, deleted: project.deletedAt })
      .from(project)
      .where(and(eq(project.organizationId, organizationId), eq(project.id, id)))
      .for("update");
    if (row && !row.deleted && !row.pending) {
      throw new Error("Unbound ready project");
    }
  }

  @Transactional()
  async cancelProvisioning(organizationId: string, id: string): Promise<void> {
    if (await this.lockProvisionedParent(organizationId)) {
      await this.closeRows(organizationId, new Date(), { id, provisioning: true });
    }
  }

  @Transactional()
  async update(
    current: Pick<Project, "id" | "organizationId" | "name">,
    identity: Pick<Project, "name" | "displayName">,
  ) {
    // Keep an expected name collision inside a savepoint. The outer durable step
    // records the business outcome even if two transactions claim a free slug.
    try {
      const [updated] = await this.connection.transaction((tx) =>
        tx
          .update(project)
          .set({ ...identity, updatedAt: new Date() })
          .where(
            and(
              eq(project.id, current.id),
              eq(project.organizationId, current.organizationId),
              readyProject,
            ),
          )
          .returning(),
      );
      if (!updated) {
        throw new Error("Locked project disappeared");
      }
      invalidate(updated, current.name);
      return true;
    } catch (error) {
      if (isProjectNameConflict(error)) {
        return false;
      }
      throw error;
    }
  }

  @Transactional()
  async close(organizationId: string, at: Date, id: string): Promise<string[]> {
    return this.closeRows(organizationId, at, { id, provisioning: false });
  }

  /** Only the transaction closing the organization may close all projects, including pending ones. */
  async closeForOrganization(organizationId: string, at: Date): Promise<string[]> {
    if (!this.txManager.isInTransaction()) {
      throw new Error("IAM transaction required");
    }
    const [claimed] = await this.connection
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, organizationId), eq(organization.lifecycleState, "PURGING")))
      .for("update");
    if (!claimed) {
      throw new Error("Missing parent purge claim");
    }
    return this.closeRows(organizationId, at);
  }

  private async closeRows(
    organizationId: string,
    at: Date,
    target?: Pick<Project, "id" | "provisioning">,
  ): Promise<string[]> {
    const rows = await this.connection
      .update(project)
      .set({ deletedAt: at, updatedAt: at, displayName: sql`name` })
      .where(
        and(
          eq(project.organizationId, organizationId),
          target ? eq(project.id, target.id) : undefined,
          target ? eq(project.provisioning, target.provisioning) : undefined,
          target && !target.provisioning ? eq(project.lifecycleState, "PURGING") : undefined,
          isNull(project.deletedAt),
        ),
      )
      .returning({ id: project.id, organizationId: project.organizationId, name: project.name });
    if (!rows.length) {
      return [];
    }
    // The composite FKs cascade from roles to permissions and assignments.
    await this.connection.delete(role).where(
      and(
        eq(role.organizationId, organizationId),
        inArray(
          role.domain,
          rows.map((row) => `project:${row.id}`),
        ),
      ),
    );
    for (const row of rows) {
      invalidate(row);
    }
    return rows.map((row) => row.id).sort();
  }

  async getConnection(
    organizationId: string,
    scope: ProjectConnectionScope,
    args: ProjectRelayInput,
    options?: CacheableOptions,
  ): Promise<ProjectConnectionResult> {
    // The resolver already validated the cursor against this scope.
    if (
      scope.kind === "none" ||
      !(
        await this.connection
          .select({ id: organization.id })
          .from(organization)
          .where(and(eq(organization.id, organizationId), readyOrganization))
      ).length
    ) {
      return {
        edges: [],
        pageInfo: {
          hasNextPage: false,
          hasPreviousPage: false,
          startCursor: null,
          endCursor: null,
        },
        totalCount: 0,
      };
    }

    return this.getVisibleConnection(organizationId, scope, args, options);
  }

  @ReadOnly()
  @Cacheable(
    projectConnection,
    (organizationId: string, scope: ProjectReadScope, args: ProjectRelayInput) => ({
      organizationId,
      scope,
      args,
    }),
  )
  private async getVisibleConnection(
    organizationId: string,
    scope: ProjectReadScope,
    args: ProjectRelayInput,
    _options?: CacheableOptions,
  ): Promise<ProjectConnectionResult> {
    const input = projectConnectionInput(organizationId, scope, args);
    const [result, totalCount] = await Promise.all([
      projectRelayQuery.execute(this.connection, input),
      projectRelayQuery.count(this.connection, { where: input.where, scope: input.scope }),
    ]);
    return {
      edges: result.edges.map(({ cursor, node }) => ({ cursor, nodeId: node.id })),
      pageInfo: result.pageInfo,
      totalCount,
    };
  }
}
function projectConnectionInput(
  organizationId: string,
  scope: ProjectConnectionScope,
  args: ProjectRelayInput,
): ProjectRelayInput {
  return {
    ...args,
    scope: {
      _and: [
        { organizationId: { _eq: organizationId } },
        {
          parent: {
            deletedAt: { _is: null },
            provisioning: { _eq: false },
            lifecycleState: { _eq: "ACTIVE" },
            suspended: { _eq: false },
          },
        },
        { deletedAt: { _is: null } },
        { provisioning: { _eq: false } },
        { lifecycleState: { _eq: "ACTIVE" } },
        { suspended: { _eq: false } },
        ...(scope.kind === "project" ? [{ id: { _eq: scope.projectId } }] : []),
      ],
    },
    orderBy: projectConnectionOrder,
    filters: {
      organizationId,
      authorizationScope: scope.kind === "project" ? `project:${scope.projectId}` : scope.kind,
    },
  };
}

function isProjectNameConflict(error: unknown): boolean {
  const seen = new Set<unknown>();
  while (error && typeof error === "object" && !seen.has(error)) {
    seen.add(error);
    const record = error as Record<string, unknown>;
    if (record.code === "23505" && record.constraint === "project_name_key") {
      return true;
    }
    error = record.cause;
  }
  return false;
}
