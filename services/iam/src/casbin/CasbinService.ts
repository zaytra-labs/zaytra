import { getCache, Invalidates, iamTags } from "@zaytra/cache";
import { enforcerQuery } from "../cache/queries.js";
import { newEnforcer, Enforcer, newModelFromString, Util } from "casbin";
import DrizzleAdapterModule from "drizzle-adapter";
import { eq, and, or, inArray } from "drizzle-orm";
import type { TransactionManager } from "@zaytra/service-runtime";

const DrizzleAdapter = (DrizzleAdapterModule as any).default as typeof DrizzleAdapterModule;

import { casbinRule } from "../repositories/models/authorization.js";
import type { NewCasbinRule } from "../repositories/models/authorization.js";
import type { Database } from "../infrastructure/db/database.js";

// ============================================================================
// Casbin Model
// ============================================================================

/**
 * Casbin Model for RBAC with Domain (Organization + Project scope)
 *
 * Each organization gets its own enforcer instance with filtered policies.
 * Domain parameter enables per-project role assignments within an organization.
 *
 * Request format: (sub, dom, obj, act)
 * - sub: subject (user ID, e.g., "user:uuid")
 * - dom: domain (required, format "prefix:id" or "prefix:*")
 * - obj: object (resource path, e.g., "org.profile", "project.members")
 * - act: action (read, write, admin)
 *
 * Action hierarchy (g2):
 *   read  ←  write  ←  admin
 * - "admin" includes "write" and "read"
 * - "write" includes "read"
 *
 * Policy format: (sub, dom, obj, act)
 * - No effect field - all policies are "allow" by default
 *
 * Grouping format:
 * - g (user, role, domain) - Assigns a user to a role within a specific domain
 * - g2 (action, action) - Action hierarchy (child inherits from parent)
 *
 * Features:
 * - keyMatch for wildcard matching in resources and domains
 * - Domain-scoped role assignments (user can be admin in one project, viewer in another)
 * - Action hierarchy via g2 grouping
 *
 * Database storage (iam.casbin_rule):
 * - Policies (ptype='p'): v0=role, v1=domain, v2=resource, v3=action, v4=orgId
 * - Groupings (ptype='g'): v0=user, v1=role, v2=domain, v3=orgId
 */
const CASBIN_MODEL_TEXT = `
[request_definition]
r = sub, dom, obj, act

[policy_definition]
p = sub, dom, obj, act

[role_definition]
g = _, _, _
g2 = _, _

[policy_effect]
e = some(where (p.eft == allow))

[matchers]
m = g(r.sub, p.sub, r.dom) && keyMatch(r.dom, p.dom) && keyMatch(r.obj, p.obj) && (r.act == p.act || g2(r.act, p.act))
`.trim();

/**
 * Action hierarchy for g2 grouping.
 * Format: [child, parent] - child action inherits from parent.
 * This means if you have "write" permission, you also have "read".
 */
const ACTION_HIERARCHY: [string, string][] = [
  ["read", "write"], // write includes read
  ["write", "admin"], // admin includes write (and transitively read)
];

/** Rule columns the Casbin model reads: p uses v0–v3, g uses v0–v2. */
const RULE_COLUMNS = {
  ptype: casbinRule.ptype,
  v0: casbinRule.v0,
  v1: casbinRule.v1,
  v2: casbinRule.v2,
  v3: casbinRule.v3,
};

type CasbinRuleRow = {
  ptype: string;
  v0: string | null;
  v1: string | null;
  v2: string | null;
  v3: string | null;
};

// ============================================================================
// Authorization Types
// ============================================================================

/**
 * Scope identifier in format "type:id".
 * Used as a building block for Domain and Resource types.
 *
 * @example
 * "org:550e8400-e29b-41d4-a716-446655440000"
 * "file:*"
 */
export type ScopeIdentifier = `${string}:${string}`;

/**
 * Domain scope - identifies the context for authorization.
 *
 * @example
 * "org" - organization-level (constant, no ID needed)
 * "project:abc123" - specific project
 */
export type Domain = "org" | ScopeIdentifier;

/**
 * Organization domain constant.
 * Use this for organization-level roles and policies.
 * No need to include orgId since organization_id column already filters by org.
 */
export const ORG_DOMAIN: Domain = "org";

/**
 * Create a domain identifier from prefix and value.
 * @param prefix - The domain prefix (e.g., "org", "project")
 * @param value - The domain value (e.g., UUID or "*")
 * @returns Domain in format "prefix:value"
 */
export function createDomain(prefix: string, value: string): Domain {
  return `${prefix}:${value}`;
}

/**
 * Resource scope for authorization checks.
 *
 * Supports three formats:
 * - "*" - global wildcard (matches everything)
 * - "type:id" - single resource (e.g., "file:123", "file:*")
 * - "parent:id/child:id" - nested resource path (e.g., "bucket:B1/file:*")
 *
 * @example
 * "*" - all resources
 * "file:550e8400-e29b-41d4-a716-446655440000" - specific file
 * "file:*" - all files
 * "bucket:B1/file:*" - all files in bucket B1
 */
/**
 * Resource types supported in policies:
 * - "*" - all resources (wildcard)
 * - "org.profile", "project.members" - dotted resource names from @zaytra/rbac
 * - "file:uuid" - scoped identifiers
 * - "bucket:B1/file:*" - nested paths
 */
export type Resource = string;
export interface EnforceParams {
  organizationId: string;
  subject: string;
  domain: Domain;
  resource: Resource;
  action: string;
}

export interface AssignRoleParams {
  organizationId: string;
  userId: string;
  role: string;
  domain: Domain;
  transactional?: boolean;
}

export interface AddPolicyParams {
  organizationId: string;
  role: string;
  domain: Domain;
  resource: Resource;
  action: string;
  transactional?: boolean;
}

export interface GetMembersParams {
  organizationId: string;
  domain: Domain;
}

export interface GroupedPermission {
  resource: string;
  actions: string[];
}

/**
 * CasbinService manages Casbin enforcers for multi-organization authorization.
 *
 * ORGANIZATION + DOMAIN ISOLATION STRATEGY:
 * - Each organization gets its own Enforcer instance (cached in memory)
 * - Policies are filtered by organizationId when loading from DB
 * - Domain is required and must use format "prefix:id" (e.g., "org:uuid", "project:uuid")
 *
 * Casbin Model:
 * - Request: (sub, dom, obj, act) - subject, domain, object, action
 * - Policy: (sub, dom, obj, act) - all policies are "allow" by default
 * - Grouping: (user, role, domain) - user has role in domain
 *
 * Domain format:
 * - "org" - organization-level resources (billing, members, settings)
 * - "project:{projectId}" - project-level resources (members, settings)
 *
 * DB Storage format (iam.casbin_rule):
 * - Policies (ptype='p'): v0=role, v1=domain, v2=resource, v3=action, organization_id
 * - Groupings (ptype='g'): v0=user, v1=role, v2=domain, organization_id
 */
export class CasbinService {
  private adapter!: DrizzleAdapterModule;
  private initialized = false;

  constructor(
    private readonly db: Database,
    private readonly txManager: TransactionManager<Database>,
  ) {}

  /**
   * Initialize the Drizzle adapter for Casbin
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    // Use type assertion because drizzle-adapter expects schema: undefined
    // but our table is in the 'iam' schema. The adapter works correctly regardless.
    this.adapter = await DrizzleAdapter.newAdapter({
      db: this.db as any,
      table: casbinRule as any,
    });

    this.initialized = true;
  }

  /**
   * Return an adapter bound to the active IAM transaction when one exists.
   * The shared adapter remains safe for reads and writes outside a transaction.
   */
  private async getPersistenceAdapter(transactional = false): Promise<DrizzleAdapterModule> {
    if (!this.initialized || !this.adapter) {
      throw new Error("CasbinService not initialized. Call initialize() first.");
    }

    if (!transactional) {
      return this.adapter;
    }
    if (!this.txManager.isInTransaction()) {
      throw new Error("Transactional Casbin persistence requires an active IAM transaction");
    }

    return DrizzleAdapter.newAdapter({
      db: this.txManager.getConnection() as any,
      table: casbinRule as any,
    });
  }

  /** Insert one durable Casbin rule without aborting the transaction on an idempotent replay. */
  private async insertRule(rule: NewCasbinRule, transactional = false): Promise<boolean> {
    if (!this.initialized || !this.adapter) {
      throw new Error("CasbinService not initialized. Call initialize() first.");
    }
    if (transactional && !this.txManager.isInTransaction()) {
      throw new Error("Transactional Casbin persistence requires an active IAM transaction");
    }

    const connection = this.txManager.getConnection();
    const inserted = await connection
      .insert(casbinRule)
      .values(rule)
      .onConflictDoNothing()
      .returning({ id: casbinRule.id });

    return inserted.length > 0;
  }

  /**
   * Get enforcer for a specific organization (with caching)
   */
  async getEnforcer(organizationId: string): Promise<Enforcer> {
    if (!this.initialized || !this.adapter) {
      throw new Error("CasbinService not initialized. Call initialize() first.");
    }

    return getCache().get(enforcerQuery, organizationId, () => this.createEnforcer(organizationId));
  }

  /**
   * Build an uncached enforcer from durable policy state.
   *
   * Workflow recovery authorization can run in a different process from the
   * mutation that changed a role or assignment. Its process-local cache may
   * therefore predate the committed change, while recovery must evaluate the
   * current IAM state.
   */
  async enforceCurrent(params: EnforceParams): Promise<boolean> {
    const { organizationId, subject, domain, resource, action } = params;
    if (!this.initialized || !this.adapter) {
      throw new Error("CasbinService not initialized. Call initialize() first.");
    }

    const casbinSubject = `user:${subject}`;
    const rules = await this.loadSubjectRules(organizationId, casbinSubject);
    if (!rules.some((rule) => rule.ptype === "g")) {
      return false;
    }

    const enforcer = await this.newEnforcer();
    await this.addRules(enforcer, rules);
    return enforcer.enforce(casbinSubject, domain, resource, action);
  }

  /**
   * Load only the rules that can decide a request for one subject.
   *
   * Groupings are always user → role (role inheritance is not stored in Casbin), so the subject's
   * groupings plus the policies of the roles they name are sufficient for the matcher. Roles with
   * the same name in other domains are included as well; the matcher filters them by domain.
   */
  private async loadSubjectRules(
    organizationId: string,
    casbinSubject: string,
  ): Promise<CasbinRuleRow[]> {
    const connection = this.txManager.getConnection();
    const subjectRoles = connection
      .select({ role: casbinRule.v1 })
      .from(casbinRule)
      .where(
        and(
          eq(casbinRule.organizationId, organizationId),
          eq(casbinRule.ptype, "g"),
          eq(casbinRule.v0, casbinSubject),
        ),
      );

    return connection
      .select(RULE_COLUMNS)
      .from(casbinRule)
      .where(
        and(
          eq(casbinRule.organizationId, organizationId),
          or(
            and(eq(casbinRule.ptype, "g"), eq(casbinRule.v0, casbinSubject)),
            and(eq(casbinRule.ptype, "p"), inArray(casbinRule.v0, subjectRoles)),
          ),
        ),
      );
  }

  private async createEnforcer(organizationId: string): Promise<Enforcer> {
    if (!this.initialized || !this.adapter) {
      throw new Error("CasbinService not initialized. Call initialize() first.");
    }

    const enforcer = await this.newEnforcer();

    // Load only policies for this organization
    await this.loadFilteredPolicies(enforcer, organizationId);

    return enforcer;
  }

  /** Create an empty enforcer with the model, domain matching and action hierarchy. */
  private async newEnforcer(): Promise<Enforcer> {
    // Create model from string
    const model = newModelFromString(CASBIN_MODEL_TEXT);

    // Create enforcer with model only (no adapter - we manage persistence manually)
    const enforcer = await newEnforcer(model);

    // Disable auto-save - we manage persistence via direct adapter calls
    enforcer.enableAutoSave(false);

    // Enable domain pattern matching for keyMatch in policies
    await enforcer.addNamedDomainMatchingFunc("g", Util.keyMatchFunc);

    // Initialize action hierarchy (g2)
    // This enables: write includes read, admin includes write+read
    for (const [child, parent] of ACTION_HIERARCHY) {
      await enforcer.addNamedGroupingPolicy("g2", child, parent);
    }

    return enforcer;
  }

  /**
   * Load policies filtered by organization ID from database.
   *
   * Uses direct SQL query to filter at DB level, then adds to enforcer
   * without the organizationId field (since model doesn't include it).
   */
  private async loadFilteredPolicies(enforcer: Enforcer, organizationId: string): Promise<void> {
    // Clear existing policies in enforcer
    enforcer.clearPolicy();

    // organization_id is the authoritative tenant scope. Database CHECK constraints keep the
    // positional Casbin copies in v4 (p) and v3 (g) equal to this value.
    const rules = await this.txManager
      .getConnection()
      .select(RULE_COLUMNS)
      .from(casbinRule)
      .where(eq(casbinRule.organizationId, organizationId));

    await this.addRules(enforcer, rules);
  }

  /** Add durable rules to an enforcer without the tenant columns the model does not use. */
  private async addRules(enforcer: Enforcer, rules: readonly CasbinRuleRow[]): Promise<void> {
    for (const rule of rules) {
      if (rule.ptype === "p") {
        // Policy format: v0=role, v1=domain, v2=resource, v3=action
        if (rule.v0 && rule.v1 && rule.v2 && rule.v3) {
          await enforcer.addPolicy(rule.v0, rule.v1, rule.v2, rule.v3);
        }
      } else if (rule.ptype === "g") {
        // Grouping format: v0=user, v1=role, v2=domain
        if (rule.v0 && rule.v1 && rule.v2) {
          await enforcer.addGroupingPolicy(rule.v0, rule.v1, rule.v2);
        }
      }
    }
  }

  /**
   * Invalidate cached enforcer for organization (call after policy changes)
   */
  /**
   * Remove all policies for a role in organization
   */
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async removeFilteredPolicy(params: { organizationId: string; role: string }): Promise<boolean> {
    const { organizationId, role } = params;
    const adapter = await this.getPersistenceAdapter(true);

    await adapter.removeFilteredPolicy("p", "p", 0, role, "", "", "", "", organizationId);

    const enforcer = await this.getEnforcer(organizationId);
    await enforcer.removeFilteredPolicy(0, role);
    return true;
  }

  // ============================================================================
  // Primary API
  // ============================================================================

  /**
   * Check if subject has permission for action on resource in domain.
   */
  async enforce(params: EnforceParams): Promise<boolean> {
    const { organizationId, subject, domain, resource, action } = params;
    const enforcer = await this.getEnforcer(organizationId);
    return enforcer.enforce(`user:${subject}`, domain, resource, action);
  }

  /**
   * Assign role to user in specific domain.
   */
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async assignRole(params: AssignRoleParams): Promise<boolean> {
    const { organizationId, userId, role, domain, transactional } = params;
    const inserted = await this.insertRule(
      {
        ptype: "g",
        v0: `user:${userId}`,
        v1: role,
        v2: domain,
        v3: organizationId,
        organizationId,
      },
      transactional,
    );
    if (!inserted) {
      return false;
    }

    if (transactional) {
      return true;
    }

    return true;
  }

  /**
   * Remove role from user in specific domain.
   */
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async removeRole(params: AssignRoleParams): Promise<boolean> {
    const { organizationId, userId, role, domain } = params;
    const adapter = await this.getPersistenceAdapter(true);

    await adapter.removePolicy("g", "g", [`user:${userId}`, role, domain, organizationId]);

    return true;
  }

  /**
   * Remove all roles for user in specific domain.
   */
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async removeAllRolesInDomain(params: Omit<AssignRoleParams, "role">): Promise<boolean> {
    const { organizationId, userId, domain, transactional } = params;
    if (transactional && !this.txManager.isInTransaction()) {
      throw new Error("Transactional Casbin persistence requires an active IAM transaction");
    }

    const connection = this.txManager.getConnection();
    await connection
      .delete(casbinRule)
      .where(
        and(
          eq(casbinRule.ptype, "g"),
          eq(casbinRule.v0, `user:${userId}`),
          eq(casbinRule.v2, domain),
          eq(casbinRule.v3, organizationId),
          eq(casbinRule.organizationId, organizationId),
        ),
      );

    return true;
  }

  /**
   * Add a policy rule.
   */
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async addPolicy(params: AddPolicyParams): Promise<boolean> {
    const { organizationId, role, domain, resource, action, transactional } = params;
    const inserted = await this.insertRule(
      {
        ptype: "p",
        v0: role,
        v1: domain,
        v2: resource,
        v3: action,
        v4: organizationId,
        organizationId,
      },
      transactional,
    );
    if (!inserted) {
      return false;
    }

    if (transactional) {
      return true;
    }

    const enforcer = await this.getEnforcer(organizationId);
    await enforcer.addPolicy(role, domain, resource, action);
    return true;
  }

  /**
   * Remove a policy rule.
   */
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async removePolicy(params: AddPolicyParams): Promise<boolean> {
    const { organizationId, role, domain, resource, action, transactional } = params;
    const adapter = await this.getPersistenceAdapter(true);

    await adapter.removePolicy("p", "p", [role, domain, resource, action, organizationId]);

    if (!transactional) {
      const enforcer = await this.getEnforcer(organizationId);
      await enforcer.removePolicy(role, domain, resource, action);
    }
    return true;
  }

  /**
   * Remove all policies for a specific role in a domain.
   */
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async removeRolePolicies(params: {
    organizationId: string;
    role: string;
    domain: Domain;
    transactional?: boolean;
  }): Promise<boolean> {
    const { organizationId, role, domain, transactional } = params;
    if (transactional && !this.txManager.isInTransaction()) {
      throw new Error("Transactional Casbin persistence requires an active IAM transaction");
    }

    const connection = this.txManager.getConnection();
    await connection
      .delete(casbinRule)
      .where(
        and(
          eq(casbinRule.ptype, "p"),
          eq(casbinRule.v0, role),
          eq(casbinRule.v1, domain),
          eq(casbinRule.v4, organizationId),
          eq(casbinRule.organizationId, organizationId),
        ),
      );

    // Invalidate enforcer so policies are reloaded on next access

    return true;
  }

  /** Remove every user assignment for one role inside the exact tenant and domain. */
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async removeRoleAssignments(params: {
    organizationId: string;
    role: string;
    domain: Domain;
    transactional?: boolean;
  }): Promise<boolean> {
    const { organizationId, role, domain, transactional } = params;
    if (transactional && !this.txManager.isInTransaction()) {
      throw new Error("Transactional Casbin persistence requires an active IAM transaction");
    }

    const connection = this.txManager.getConnection();
    await connection
      .delete(casbinRule)
      .where(
        and(
          eq(casbinRule.ptype, "g"),
          eq(casbinRule.v1, role),
          eq(casbinRule.v2, domain),
          eq(casbinRule.v3, organizationId),
          eq(casbinRule.organizationId, organizationId),
        ),
      );

    return true;
  }

  /**
   * Get members for specific domain.
   */
  async getMembers(params: GetMembersParams): Promise<Array<{ userId: string; role: string }>> {
    const { organizationId, domain } = params;
    const groupings = await this.db
      .select({ user: casbinRule.v0, role: casbinRule.v1 })
      .from(casbinRule)
      .where(
        and(
          eq(casbinRule.organizationId, organizationId),
          eq(casbinRule.ptype, "g"),
          eq(casbinRule.v2, domain),
          eq(casbinRule.v3, organizationId),
        ),
      );
    return groupings.flatMap(({ user, role }) =>
      user && role ? [{ userId: user.startsWith("user:") ? user.substring(5) : user, role }] : [],
    );
  }

  /**
   * Get all policies for an organization.
   */
  async getPolicies(organizationId: string): Promise<string[][]> {
    const enforcer = await this.getEnforcer(organizationId);
    return enforcer.getPolicy();
  }

  /**
   * Get policies for a specific role in organization.
   * Policy format: [role, domain, resource, action]
   */
  async getPoliciesForRole(organizationId: string, role: string): Promise<string[][]> {
    const enforcer = await this.getEnforcer(organizationId);
    // fieldIndex 0 = role field in policy tuple
    const ROLE_FIELD_INDEX = 0;
    return enforcer.getFilteredPolicy(ROLE_FIELD_INDEX, role);
  }

  /**
   * Get policies for a specific role in a specific domain.
   * Policy format: [role, domain, resource, action]
   */
  async getPoliciesForRoleInDomain(
    organizationId: string,
    role: string,
    domain: Domain,
  ): Promise<string[][]> {
    const enforcer = await this.getEnforcer(organizationId);
    // fieldIndex 0 = role, the next filtered field is domain
    const ROLE_FIELD_INDEX = 0;
    return enforcer.getFilteredPolicy(ROLE_FIELD_INDEX, role, domain);
  }

  /** Read the committed/current-transaction role policies without using the enforcer cache. */
  async getPersistedPoliciesForRoleInDomain(
    organizationId: string,
    role: string,
    domain: Domain,
  ): Promise<Array<{ resource: string; action: string }>> {
    const connection = this.txManager.getConnection();
    const policies = await connection
      .select({ resource: casbinRule.v2, action: casbinRule.v3 })
      .from(casbinRule)
      .where(
        and(
          eq(casbinRule.ptype, "p"),
          eq(casbinRule.v0, role),
          eq(casbinRule.v1, domain),
          eq(casbinRule.v4, organizationId),
          eq(casbinRule.organizationId, organizationId),
        ),
      );
    return policies.flatMap(({ resource, action }) =>
      resource && action ? [{ resource, action }] : [],
    );
  }

  /**
   * Get grouped policies for a role.
   * Aggregates policies by resource with actions as array.
   */
  async getGroupedPoliciesForRole(
    organizationId: string,
    role: string,
  ): Promise<GroupedPermission[]> {
    const policies = await this.getPoliciesForRole(organizationId, role);

    const map = new Map<string, GroupedPermission>();

    for (const [, , resource, action] of policies) {
      const existing = map.get(resource);
      if (existing) {
        existing.actions.push(action);
      } else {
        map.set(resource, { resource, actions: [action] });
      }
    }

    return Array.from(map.values());
  }

  /**
   * Get all grouping policies for an organization.
   */
  async getGroupingPolicies(organizationId: string): Promise<string[][]> {
    const enforcer = await this.getEnforcer(organizationId);
    return enforcer.getGroupingPolicy();
  }

  /**
   * Add multiple policies.
   * Much more efficient than calling addPolicy() multiple times.
   */
  @Invalidates(
    ({ args }: { args: [{ organizationId: string }, ...unknown[]]; result: unknown }) => [
      iamTags.org(args[0].organizationId),
    ],
  )
  async addPolicies(params: {
    organizationId: string;
    policies: Array<{
      role: string;
      domain: Domain;
      resource: Resource;
      action: string;
    }>;
  }): Promise<void> {
    const { organizationId, policies } = params;

    if (policies.length === 0) {
      return;
    }

    await this.txManager
      .getConnection()
      .insert(casbinRule)
      .values(
        policies.map((policy) => ({
          ptype: "p",
          v0: policy.role,
          v1: policy.domain,
          v2: policy.resource,
          v3: policy.action,
          v4: organizationId,
          organizationId,
        })),
      )
      .onConflictDoNothing();

    // Invalidate enforcer once at the end
  }

  /**
   * Batch check permissions for multiple requests.
   * More efficient than calling enforce() multiple times.
   *
   * @param organizationId - Organization to check in
   * @param requests - Array of {subject, domain, resource, action}
   * @returns Array of boolean results in same order as requests
   */
  async batchEnforce(params: {
    organizationId: string;
    requests: Array<{
      subject: string;
      domain: Domain;
      resource: Resource;
      action: string;
    }>;
  }): Promise<boolean[]> {
    const { organizationId, requests } = params;
    const enforcer = await this.getEnforcer(organizationId);

    // Convert to Casbin batch format: [[sub, dom, obj, act], ...]
    const casbinRequests = requests.map((req) => [
      `user:${req.subject}`,
      req.domain,
      req.resource,
      req.action,
    ]);

    return enforcer.batchEnforce(casbinRequests);
  }
}
