import { measureAuthorization } from "@zaytra/rbac";
import { lockAuthorizationFacts } from "./lockAuthorizationFacts.js";
import { Cacheable, uncached, type CacheableOptions } from "@zaytra/cache";
import { normalizeReadDomain } from "@zaytra/rbac";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { domainOf, projectDomainId, scopeOf } from "../../authorization/accessScope.js";
import {
  freezeFacts,
  pairKey,
  readRoleSelector,
  restoreSnapshot,
  selectorKey,
  type AuthorizationRead,
  type AuthorizationSnapshot,
  type ReadResult,
  type RoleSelector,
} from "../../authorization/authorizationSnapshot.js";
import { contextSelection, type ContextSelection } from "../../cache/queries.js";
import { BaseRepository } from "../BaseRepository.js";

const uuid = z.uuid();
const readId = uuid.toLowerCase();
const name = z.string().min(1);
const tenantSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("organizationId"),
    organizationId: readId,
    organizationName: name.optional(),
  }),
  z.strictObject({ kind: z.literal("organizationName"), organizationName: name }),
  z.strictObject({
    kind: z.literal("projectName"),
    projectName: name,
    organizationId: readId.optional(),
    projectId: readId.optional(),
  }),
]);
const projectKeys = z.array(z.object({ id: uuid, name }));
const matches = z.array(
  z.strictObject({ position: z.int().nonnegative(), userId: z.string().min(1).nullable() }),
);
const domains = z.array(z.strictObject({ userId: z.string().min(1), domain: z.string() }));

/** A domain from a role is data, never an expression to cast to UUID. */
function scope(domain: SQL) {
  return sql`CASE WHEN ${domain} = 'org' THEN
      jsonb_build_object('kind', 'org', 'organizationId', o.id)
    WHEN ${domain} LIKE 'project:%' THEN
      jsonb_build_object('kind', 'project', 'organizationId', o.id, 'projectId', substr(${domain}, 9))
    END`;
}

function readKeys(request: AuthorizationRead) {
  const { actorId, tenant } = request;
  const pairs = new Map<string, { user_id: string; domain: string }>();
  const projectIds = new Set<string>();
  const readDomain = (value: string) => {
    const domain = normalizeReadDomain(value);
    if (!domain) {
      throw new Error("Invalid authorization domain");
    }
    const id = projectDomainId(domain);
    if (id) {
      projectIds.add(id);
    }
    return domain;
  };
  const add = (userId: string, value: string) => {
    if (!userId) {
      throw new Error("Missing authorization subject");
    }
    const domain = readDomain(value);
    pairs.set(pairKey(userId, "org"), { user_id: userId, domain: "org" });
    pairs.set(pairKey(userId, domain), { user_id: userId, domain });
  };
  for (const pair of request.pairs ?? []) {
    add(pair.userId, pair.domain);
  }
  if (actorId !== undefined) {
    add(actorId, "org");
  }
  const selectors = new Map<string, RoleSelector>();
  for (const selector of request.roles ?? []) {
    const role = readRoleSelector(selector);
    const org = role.kind === "id" ? role.organizationId : role.scope.organizationId;
    if (tenant.kind !== "organizationId" || org !== tenant.organizationId) {
      throw new Error("Role selector outside the requested organization");
    }
    if (role.kind === "id") {
      uuid.parse(role.roleId);
    }
    selectors.set(selectorKey(role), role);
    if (role.kind === "name") {
      const domain = domainOf(role.scope);
      if (actorId !== undefined) {
        add(actorId, domain);
      } else {
        readDomain(domain);
      }
    }
  }
  const invites = (request.invites ?? []).map(({ position, email, domains }) => {
    return {
      position,
      email: email.trim().toLowerCase(),
      domains: [...new Set(["org", ...domains.map(readDomain)])],
    };
  });
  if (invites.length !== new Set(invites.map((i) => i.position)).size) {
    throw new Error("Duplicate invitation position");
  }
  return {
    pairs: [...pairs.values()],
    projectIds: [...projectIds],
    selectors: [...selectors.values()],
    invites,
  };
}

type Keys = ReturnType<typeof readKeys>;

/** Each collection has its own aggregate. The statement snapshot includes all dependent reads. */
function statement(request: AuthorizationRead, keys: Keys) {
  const { tenant, actorId } = request;
  const byProject = tenant.kind === "projectName";
  const orgId = tenant.kind === "organizationName" ? undefined : tenant.organizationId;
  const orgName = byProject ? undefined : tenant.organizationName;
  const requestedRoles = keys.selectors.map((r) =>
    r.kind === "id" ? { id: r.roleId } : { domain: domainOf(r.scope), name: r.name },
  );
  const targets = requestedRoles.length
    ? sql`
    SELECT r.id, r.domain FROM ready_org o
    JOIN iam.role r ON r.organization_id = o.id
    JOIN jsonb_to_recordset(${JSON.stringify(requestedRoles)}::jsonb) k(id uuid, domain text, name text)
      ON r.id = k.id OR (r.domain, r.name) = (k.domain, k.name)`
    : sql`SELECT NULL::uuid AS id, NULL::text AS domain WHERE false`;
  const inviteLookup = keys.invites.length
    ? sql`
    SELECT i.position, u.id AS user_id, i.domains
    FROM jsonb_to_recordset(${JSON.stringify(keys.invites)}::jsonb) i(position int, email text, domains jsonb)
    LEFT JOIN iam.platform_identity u ON u.email = i.email AND u.status = 'active' AND u.email_verified`
    : sql`SELECT NULL::int AS position, NULL::text AS user_id, NULL::jsonb AS domains WHERE false`;
  const projectWhere = [
    ...(keys.projectIds.length
      ? [
          sql`p.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(keys.projectIds)}::jsonb)::uuid)`,
        ]
      : []),
    ...(byProject ? [sql`p.id = o.selected_id`] : []),
    ...(keys.selectors.some((r) => r.kind === "id")
      ? [sql`'project:' || p.id::text IN (SELECT domain FROM candidate_roles)`]
      : []),
  ];
  const admins = request.includeOrgAdmins
    ? sql`ARRAY(
    SELECT m.user_id FROM iam.organization_member m
    JOIN iam.platform_identity u ON u.id = m.user_id AND u.status = 'active'
    JOIN iam.user_role a ON (a.organization_id,a.user_id,a.domain) = (m.organization_id,m.user_id,'org')
    JOIN iam.role r ON (r.organization_id,r.domain,r.id) = (a.organization_id,a.domain,a.role_id)
    WHERE m.organization_id = o.id AND r.is_system AND r.name = 'admin' ORDER BY m.user_id
  )`
    : sql`NULL`;
  return sql`WITH ready_org AS (
    SELECT o.id, ${byProject ? sql`s.id` : sql`NULL::uuid`} AS selected_id,
      ${request.includeProfile ? sql`jsonb_build_object('name',o.name,'displayName',o.display_name,'logoId',o.logo_id)` : sql`NULL`} AS profile
    FROM iam.organization o
    ${
      byProject
        ? sql`JOIN iam.project s ON s.organization_id = o.id AND s.deleted_at IS NULL
      AND NOT s.provisioning AND s.lifecycle_state = 'ACTIVE' AND NOT s.suspended AND s.name = ${tenant.projectName}
      ${tenant.projectId !== undefined ? sql`AND s.id = ${tenant.projectId}::uuid` : sql.empty()}`
        : sql.empty()
    }
    WHERE o.deleted_at IS NULL AND NOT o.provisioning AND o.lifecycle_state = 'ACTIVE' AND NOT o.suspended
      AND NOT EXISTS (SELECT FROM iam.instance_settings WHERE maintenance)
      ${orgId !== undefined ? sql`AND o.id = ${orgId}::uuid` : sql.empty()}
      ${orgName !== undefined ? sql`AND o.name = ${orgName}` : sql.empty()}
  ), candidate_roles AS (${targets}),
  ready_projects AS (
    SELECT p.id, p.organization_id AS "organizationId", p.name, p.display_name AS "displayName", p.status
    FROM iam.project p JOIN ready_org o ON p.organization_id = o.id
    WHERE p.deleted_at IS NULL AND NOT p.provisioning AND p.lifecycle_state = 'ACTIVE' AND NOT p.suspended
      AND (${projectWhere.length ? sql.join(projectWhere, sql` OR `) : sql`false`})
  ), role_targets AS (
    SELECT DISTINCT id, domain FROM candidate_roles
    WHERE domain = 'org' OR domain IN (SELECT 'project:' || id::text FROM ready_projects)
  ), invites AS (${inviteLookup}),
  requested AS (
    SELECT user_id, domain FROM jsonb_to_recordset(${JSON.stringify(keys.pairs)}::jsonb) q(user_id text, domain text)
    ${keys.invites.length ? sql`UNION SELECT user_id, jsonb_array_elements_text(domains) FROM invites WHERE user_id IS NOT NULL` : sql.empty()}
    ${actorId && requestedRoles.length ? sql`UNION SELECT ${actorId}::text, domain FROM role_targets` : sql.empty()}
    ${actorId && byProject ? sql`UNION SELECT ${actorId}::text, 'project:' || selected_id::text FROM ready_org` : sql.empty()}
  ), subjects AS (
    SELECT u.id AS user_id, m.id AS membership_id, m.is_owner
    FROM (SELECT DISTINCT user_id FROM requested) q
    JOIN iam.platform_identity u ON u.id = q.user_id AND u.status = 'active'
    CROSS JOIN ready_org o
    LEFT JOIN iam.organization_member m ON (m.organization_id, m.user_id) = (o.id, u.id)
  ), assignments AS (
    SELECT a.id, a.user_id, a.domain, a.role_id FROM requested q
    JOIN subjects s ON s.user_id = q.user_id AND s.membership_id IS NOT NULL
    CROSS JOIN ready_org o
    JOIN iam.user_role a ON (a.organization_id, a.user_id, a.domain) = (o.id, q.user_id, q.domain)
    WHERE q.domain = 'org' OR q.domain IN (SELECT 'project:' || id::text FROM ready_projects)
  ), roles AS (
    SELECT r.id, r.organization_id, r.domain, r.name, r.is_system FROM ready_org o
    JOIN iam.role r ON r.organization_id = o.id
    JOIN (SELECT role_id AS id, domain FROM assignments UNION SELECT id, domain FROM role_targets) k
      ON (r.id, r.domain) = (k.id, k.domain)
  )
  SELECT o.id, o.profile,
    COALESCE((SELECT jsonb_agg(p ORDER BY p.id) FROM ready_projects p),'[]') AS projects,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('userId', q.user_id, 'domain', q.domain)
      ORDER BY q.user_id, q.domain) FROM requested q),'[]') AS pairs,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('position', i.position, 'userId', i.user_id)
      ORDER BY i.position) FROM invites i),'[]') AS invites,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('userId', s.user_id,
      'membership', CASE WHEN s.membership_id IS NOT NULL THEN jsonb_build_object(
        'organizationId', o.id, 'membershipId', s.membership_id, 'userId', s.user_id, 'isOwner', s.is_owner) END)
      ORDER BY s.user_id) FROM subjects s),'[]') AS subjects,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('assignmentId', a.id, 'roleId', a.role_id,
      'userId', a.user_id, 'scope', ${scope(sql`a.domain`)}) ORDER BY a.user_id, a.domain)
      FROM assignments a),'[]') AS assignments,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('roleId', r.id, 'scope', ${scope(sql`r.domain`)},
      'name', r.name, 'isSystem', r.is_system) ||
      CASE WHEN r.is_system THEN '{}'::jsonb ELSE jsonb_build_object('permissions',
        COALESCE((SELECT jsonb_agg(jsonb_build_object('resource',g.resource,'action',g.action)
          ORDER BY g.resource,g.action) FROM iam.role_permission g
          WHERE (g.organization_id,g.role_id) = (r.organization_id,r.id)),'[]')) END
      ORDER BY r.id) FROM roles r),'[]') AS roles,
    ${admins} AS admins
  FROM ready_org o`;
}

function decode(request: AuthorizationRead, keys: Keys, row: Record<string, unknown>): ReadResult {
  const { tenant, actorId } = request;
  const organizationId = z.string().parse(row.id);
  const invites = matches.parse(row.invites);
  const positions = new Map(invites.map((i) => [i.position, i.userId]));
  if (
    positions.size !== invites.length ||
    positions.size !== keys.invites.length ||
    keys.invites.some((i) => !positions.has(i.position))
  ) {
    throw new Error("Incomplete invitation matches");
  }
  const rawPairs = domains.parse(row.pairs);
  const pairs = rawPairs.map((p) => ({
    userId: p.userId,
    scope: scopeOf(organizationId, p.domain),
  }));
  const snapshot = restoreSnapshot({
    organizationId,
    coverage: {
      userIds: [...new Set(rawPairs.map((p) => p.userId))],
      pairs,
      roleSelectors: keys.selectors,
      includeOrgAdmins: !!request.includeOrgAdmins,
      // Name-only selection and unmatched invitations can request a project without a user pair.
      projectIds: [
        ...new Set([
          ...keys.projectIds,
          ...(tenant.kind === "projectName"
            ? projectKeys
                .parse(row.projects)
                .filter((p) => p.name === tenant.projectName)
                .map((p) => p.id)
            : []),
        ]),
      ],
    },
    projects: row.projects,
    subjects: row.subjects,
    roles: row.roles,
    assignments: row.assignments,
    ...(request.includeOrgAdmins ? { orgAdminIds: row.admins } : {}),
    ...(request.includeProfile ? { profile: row.profile } : {}),
  });
  const expected = new Set(keys.pairs.map((p) => pairKey(p.user_id, p.domain)));
  for (const invite of keys.invites) {
    const user = positions.get(invite.position);
    if (user) {
      for (const domain of invite.domains) {
        expected.add(pairKey(user, domain));
      }
    }
  }
  if (
    tenant.kind !== "organizationName" &&
    tenant.organizationId !== undefined &&
    tenant.organizationId !== organizationId
  ) {
    throw new Error("Unexpected organization");
  }
  if (tenant.kind === "projectName") {
    const project = snapshot.projects.find((p) => p.name === tenant.projectName);
    if (!project || (tenant.projectId !== undefined && tenant.projectId !== project.id)) {
      throw new Error("Unexpected project selection");
    }
    if (actorId) {
      expected.add(pairKey(actorId, `project:${project.id}`));
    }
  }
  if (actorId) {
    const ids = new Set(keys.selectors.flatMap((r) => (r.kind === "id" ? [r.roleId] : [])));
    for (const role of snapshot.roles) {
      if (ids.has(role.roleId)) {
        expected.add(pairKey(actorId, domainOf(role.scope)));
      }
    }
  }
  if (
    rawPairs.length !== expected.size ||
    rawPairs.some((p) => !expected.has(pairKey(p.userId, p.domain)))
  ) {
    throw new Error("Incomplete IAM authorization coverage");
  }
  return freezeFacts({ kind: "ready", snapshot, invites });
}

export class AuthorizationStateReader extends BaseRepository {
  /** A failed attempt rolls back only its locks. Successful locks survive RELEASE until the command ends. */
  withLockAttempt<T>(work: () => Promise<T>): Promise<T> {
    this.requireTransaction();
    return this.connection.transaction(async () => work());
  }

  lockDependencies(snapshot: AuthorizationSnapshot, mode: "share" | "update") {
    this.requireTransaction();
    return lockAuthorizationFacts(this.connection, snapshot, mode);
  }

  readCurrent(request: AuthorizationRead): Promise<ReadResult> {
    uncached(this.txManager.isInTransaction() ? "transaction" : "live-authorization");
    return this.select(request);
  }

  readInTransaction(request: AuthorizationRead): Promise<ReadResult> {
    this.requireTransaction();
    return this.readCurrent(request);
  }

  /** Only this narrow path has complete dependencies known before the query. */
  readForContext(selection: ContextSelection) {
    return this.contextFacts(selection, { cache: "no-store" });
  }

  @Cacheable(contextSelection, (selection: ContextSelection) => selection)
  private contextFacts(
    { organizationId, userId, project }: ContextSelection,
    _options?: CacheableOptions,
  ) {
    return this.select({
      tenant: project
        ? { kind: "projectName", projectName: project.name, projectId: project.id, organizationId }
        : { kind: "organizationId", organizationId },
      actorId: userId,
    });
  }

  private select(input: AuthorizationRead): Promise<ReadResult> {
    return measureAuthorization("snapshot", () => this.loadSnapshot(input));
  }

  private async loadSnapshot(input: AuthorizationRead): Promise<ReadResult> {
    const request = { ...structuredClone(input), tenant: tenantSchema.parse(input.tenant) };
    const keys = readKeys(request);
    const { rows } = await this.connection.execute(statement(request, keys));
    if (rows.length === 0) {
      return { kind: "unavailable" };
    }
    if (rows.length !== 1) {
      throw new Error("Ambiguous IAM tenant selector");
    }
    return decode(request, keys, rows[0]!);
  }
}
