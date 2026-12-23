import type { Action, Domain, ResourceName } from "@zaytra/rbac";
import type {
  AccessRequest,
  AccessScope,
  AssignmentRef,
  MembershipRef,
  RoleRef,
} from "../../authorization/accessScope.js";

// Operations use normalized inputs. The scope supplies the domain and target identifies the
// recipient for single member actions. Tests own setup, invocation and side-effect assertions.
const reportGrant = { resource: "project.grant-reports", action: "read" } as const;
type Permission = Readonly<{ resource: ResourceName; action: Action }> | typeof reportGrant;
type Grant = Readonly<{ domain: Domain; role: string }>;
type Assignment = AssignmentRef & Readonly<{ role: string }>;
type CustomRole = RoleRef & Readonly<{ name: string; permissions: readonly Permission[] }>;
type Fields = Readonly<{ displayName?: string; logoId?: string | null }>;
type MemberChange =
  | { readonly action: "INVITE"; readonly email: string; readonly roles: readonly Grant[] }
  | { readonly action: "REMOVE"; readonly userId: string }
  | ({ readonly action: "GRANT_ACCESS" | "CHANGE_ROLE"; readonly userId: string } & Grant)
  | { readonly action: "REMOVE_ACCESS"; readonly userId: string; readonly domain: Domain };

type Operation =
  | ({ kind: "authorize" } & Omit<AccessRequest, "scope">)
  | { kind: "organizationMembers"; first: number }
  | { kind: "projectRead" | "organizationDelete" | "projectDelete" | "memberRemove" }
  | {
      kind: "organizationCreate" | "projectCreate" | "projectUpdate";
      name: string;
      displayName: string;
    }
  | {
      kind: "organizationUpdate";
      fields?: Fields;
      proposalId?: string;
      members?: readonly MemberChange[];
    }
  | { kind: "restoreTenant"; requestId: string }
  | { kind: "ownership"; proposalId: string }
  | { kind: "proposeOwnership"; recipientId: string }
  | { kind: "memberInvite"; email: string; roles: readonly Grant[] }
  | { kind: "memberAccessGrant" | "memberRoleChange"; role: string }
  | { kind: "memberAccessRemove" }
  | { kind: "roleCreate"; name: string; displayName: string; permissions: readonly Permission[] }
  | {
      kind: "roleUpdate";
      roleId: string;
      displayName?: string;
      permissions?: readonly Permission[];
    }
  | { kind: "roleDelete"; roleId: string };

type Facts = Readonly<{
  ownerId?: string;
  proposal?: { id: string; recipient: string; reauthenticated: boolean };
  memberships?: readonly MembershipRef[];
  assignments?: readonly Assignment[];
  customRoles?: readonly CustomRole[];
  projects?: readonly (AccessScope & {
    readonly kind: "project";
    readonly status: "ACTIVE" | "INACTIVE" | "pending";
  })[];
  extraOrgAdminGrants?: readonly Permission[];
  projectStatus?: "ACTIVE" | "INACTIVE" | "pending" | "closed";
  selectedProjectId?: string;
  accountEmail?: string;
  accountExists?: boolean;
  operatorId?: string;
  deletionRequest?: { readonly id: string; readonly generation: number; readonly held: boolean };
  emailVerified?: boolean;
  logoId?: string;
  failureAtPosition?: number;
  removeCreatorBeforeConfirmation?: boolean;
  closeParentBeforeConfirmation?: boolean;
  priorGrant?: {
    readonly assignmentId: string;
    readonly historyDeleted: boolean;
    readonly acceptedAtMs: number;
  };
  delivery?: { readonly kind: "request" | "redelivery"; readonly atMs: number };
}>;

type Expected = Readonly<{
  contextAllowed?: boolean;
  outcome:
    | "allowed"
    | "denied"
    | "hidden"
    | "notFound"
    | "applied"
    | "unchanged"
    | "conflict"
    | "replayed"
    | "rolledBack";
  error?: string;
  errorPath?: readonly string[];
  ownerId?: string;
  membershipId?: string;
  membershipIds?: readonly string[];
  totalCount?: number;
  assignmentId?: string;
  member?: null;
  role?: string;
  roles?: readonly Grant[];
  permissions?: readonly Permission[];
  removedIds?: readonly string[];
  closedIds?: readonly string[];
  newAssignment?: boolean;
  grantedBy?: string;
  preservedIds?: readonly string[];
  applied?: readonly boolean[];
  auditPositions?: readonly number[];
  eventCount?: number;
  logoId?: string;
  windowMs?: number;
  projectVisibleToCreator?: boolean;
  suspended?: boolean;
  generation?: number;
  mediaGroupRemoved?: boolean;
}>;

export interface AccessCase {
  readonly actor: { readonly userId: string } | { readonly service: string };
  readonly target: string | null;
  readonly scope: AccessScope | null;
  readonly facts: Facts;
  readonly operation: Readonly<Operation>;
  readonly expected: Expected;
  readonly scenarioId: `SC-${string}`;
}

const organizationId = "018f8f6d-7980-7000-9000-000000000001";
const otherOrganizationId = "018f8f6d-7980-7000-9000-000000000002";
const org = { kind: "org", organizationId } as const;
const project = {
  kind: "project",
  organizationId,
  projectId: "018f8f6d-7980-7000-9000-000000000011",
} as const;
const otherProject = { ...project, projectId: "018f8f6d-7980-7000-9000-000000000012" };
const domain = `project:${project.projectId}` as const;
const owner = { userId: "018f8f6d-7980-7000-9000-000000000021" };
const manager = { userId: "018f8f6d-7980-7000-9000-000000000022" };
const recipient = "018f8f6d-7980-7000-9000-000000000023";
const instanceOperator = "018f8f6d-7980-7000-9000-000000000024";
const deletionRequestId = "018f8f6d-7980-7000-9000-000000000034";
const proposal = {
  id: "018f8f6d-7980-7000-9000-000000000033",
  recipient: manager.userId,
  reauthenticated: true,
} as const;
const ownerMembership = {
  organizationId,
  ...owner,
  membershipId: "018f8f6d-7980-7000-9000-000000000031",
};
const managerMembership = {
  organizationId,
  ...manager,
  membershipId: "018f8f6d-7980-7000-9000-000000000032",
};
const membership = {
  organizationId,
  userId: recipient,
  membershipId: "018f8f6d-7980-7000-9000-000000000033",
};
const ownerAdmin = {
  scope: org,
  ...owner,
  role: "admin",
  assignmentId: "018f8f6d-7980-7000-9000-000000000041",
};
const managerAdmin = {
  scope: org,
  ...manager,
  role: "admin",
  assignmentId: "018f8f6d-7980-7000-9000-000000000042",
};
const viewer = {
  scope: project,
  userId: recipient,
  role: "viewer",
  assignmentId: "018f8f6d-7980-7000-9000-000000000043",
};
const otherViewer = {
  ...viewer,
  scope: otherProject,
  assignmentId: "018f8f6d-7980-7000-9000-000000000044",
};
const projectManager = {
  ...manager,
  scope: project,
  role: "manager",
  assignmentId: "018f8f6d-7980-7000-9000-000000000045",
};
const orgMember = {
  scope: org,
  userId: recipient,
  role: "member",
  assignmentId: "018f8f6d-7980-7000-9000-000000000046",
};
const readData = { resource: "project.data", action: "read" } as const;
const writeProfile = { resource: "project.profile", action: "write" } as const;
const operator = {
  scope: project,
  roleId: "018f8f6d-7980-7000-9000-000000000051",
  name: "operator",
  permissions: [readData, writeProfile],
} as const;
const memberManager = {
  scope: org,
  roleId: "018f8f6d-7980-7000-9000-000000000052",
  name: "member-manager",
  permissions: [
    { resource: "org.members", action: "write" },
    { resource: "org.profile", action: "read" },
  ],
} as const;
const organization = {
  ownerId: owner.userId,
  memberships: [ownerMembership, managerMembership, membership],
  assignments: [ownerAdmin, managerAdmin],
} as const;
const roster = {
  ...organization,
  assignments: [ownerAdmin, { ...projectManager, userId: owner.userId, role: "admin" }, viewer],
} as const;
const adminWithViewer = {
  ...organization,
  assignments: [ownerAdmin, managerAdmin, { ...projectManager, role: "viewer" }],
} as const;
// Deliberately inconsistent historical data isolates the last-admin guard from owner protection.
const lastAdmin = {
  actor: { userId: recipient },
  target: manager.userId,
  scope: org,
  facts: {
    memberships: [managerMembership, membership],
    assignments: [managerAdmin, { ...orgMember, role: memberManager.name }],
    customRoles: [
      {
        ...memberManager,
        permissions: [
          { resource: "org.members", action: "admin" },
          { resource: "org.profile", action: "read" },
        ],
      },
    ],
  },
  expected: {
    outcome: "conflict",
    preservedIds: [managerMembership.membershipId, managerAdmin.assignmentId],
    eventCount: 0,
  },
} as const;
const limitedManager = {
  ...organization,
  customRoles: [memberManager],
  assignments: [ownerAdmin, { ...managerAdmin, role: memberManager.name }, projectManager],
} as const;
const projectCreator = {
  ...limitedManager,
  customRoles: [
    {
      ...memberManager,
      permissions: [
        { resource: "org.projects", action: "write" },
        { resource: "org.profile", action: "read" },
        { resource: "org.members", action: "read" },
      ],
    },
  ],
} as const;
const extraOrgAdminGrants = [reportGrant] as const;
const combinedRole = {
  kind: "roleCreate",
  name: "publisher",
  displayName: "Publisher",
  permissions: [reportGrant, { resource: "project.data", action: "write" }],
} as const;
const extendedAdmin = {
  ...organization,
  extraOrgAdminGrants,
  assignments: [ownerAdmin, managerAdmin, projectManager],
} as const;
const priorGrant = {
  assignmentId: viewer.assignmentId,
  historyDeleted: true,
  acceptedAtMs: 4900,
} as const;
const invite = {
  email: "new@example.com",
  roles: [
    { domain: "org", role: "member" },
    { domain, role: "manager" },
  ],
} as const;
const grant = { action: "GRANT_ACCESS", userId: recipient, domain, role: "viewer" } as const;
const oldLogo = "018f8f6d-7980-7000-9000-000000000061";
const newLogo = "018f8f6d-7980-7000-9000-000000000062";
const orgCommand = { actor: owner, target: null, scope: org, facts: organization } as const;
const projectCommand = { ...orgCommand, scope: project } as const;
const onMember = { ...projectCommand, target: recipient } as const;
const recipientOperator = { ...viewer, role: operator.name } as const;
const managerOperator = { ...projectManager, role: operator.name } as const;
const onRole = {
  ...projectCommand,
  facts: {
    ...organization,
    customRoles: [operator],
    assignments: [ownerAdmin, managerAdmin, recipientOperator, managerOperator],
  },
} as const;
const roleAndAssignmentIds = [
  operator.roleId,
  recipientOperator.assignmentId,
  managerOperator.assignmentId,
] as const;

const restrictedRole = {
  kind: "roleCreate",
  name: "data-admin",
  displayName: "Data administrator",
  permissions: [writeProfile, { resource: "project.data", action: "admin" }],
} as const;

// Isolate the project grant in each row of the action hierarchy.
const directlyAssigned = { ...projectCommand, actor: manager, facts: limitedManager } as const;
const directAdmin = {
  ...directlyAssigned,
  facts: {
    ...limitedManager,
    assignments: [
      ownerAdmin,
      { ...managerAdmin, role: memberManager.name },
      { ...projectManager, role: "admin" },
    ],
  },
} as const;
const directViewer = {
  ...directlyAssigned,
  facts: {
    ...limitedManager,
    assignments: [
      ownerAdmin,
      { ...managerAdmin, role: memberManager.name },
      { ...projectManager, role: "viewer" },
    ],
  },
} as const;

// Each group supplies inputs to a named component check. A component may exercise only part
// of the canonical scenario, such as delegation or the identity passed to the workflow registry.
export const componentCases = {
  contextualAuthorization: [
    {
      ...projectCommand,
      actor: manager,
      facts: { ...adminWithViewer, selectedProjectId: project.projectId },
      operation: { kind: "authorize", resource: "project.profile", action: "write" },
      expected: { outcome: "allowed", contextAllowed: true },
      scenarioId: "SC-rb16",
    },
    {
      ...projectCommand,
      actor: manager,
      facts: { ...adminWithViewer, selectedProjectId: project.projectId },
      operation: { kind: "authorize", resource: "project.data", action: "admin" },
      expected: { outcome: "denied", contextAllowed: false },
      scenarioId: "SC-rb16",
    },
    {
      ...directlyAssigned,
      facts: { ...limitedManager, selectedProjectId: otherProject.projectId },
      operation: { kind: "authorize", resource: "project.data", action: "write" },
      expected: { outcome: "allowed", contextAllowed: false },
      scenarioId: "SC-rb23",
    },
    {
      ...projectCommand,
      facts: {
        ...organization,
        selectedProjectId: project.projectId,
        projectStatus: "pending",
      },
      operation: { kind: "authorize", resource: "project.data", action: "admin" },
      expected: { outcome: "denied", contextAllowed: false },
      scenarioId: "SC-rb12",
    },
    {
      ...projectCommand,
      facts: { ...organization, selectedProjectId: project.projectId, projectStatus: "INACTIVE" },
      operation: { kind: "authorize", resource: "project.data", action: "admin" },
      expected: { outcome: "allowed", contextAllowed: true },
      scenarioId: "SC-rb23",
    },
  ],
  grantInput: [
    {
      ...onMember,
      operation: { kind: "memberAccessGrant", role: "viewer" },
      expected: { outcome: "applied", role: "viewer", newAssignment: true },
      scenarioId: "SC-ar15",
    },
  ],
  hierarchy: [
    {
      ...directAdmin,
      operation: { kind: "authorize", resource: "project.data", action: "admin" },
      expected: { outcome: "allowed" },
      scenarioId: "SC-7ygn",
    },
    {
      ...directAdmin,
      operation: { kind: "authorize", resource: "project.data", action: "write" },
      expected: { outcome: "allowed" },
      scenarioId: "SC-7ygn",
    },
    {
      ...directAdmin,
      operation: { kind: "authorize", resource: "project.data", action: "read" },
      expected: { outcome: "allowed" },
      scenarioId: "SC-7ygn",
    },
    {
      ...directlyAssigned,
      operation: { kind: "authorize", resource: "project.data", action: "admin" },
      expected: { outcome: "denied" },
      scenarioId: "SC-7ygn",
    },
    {
      ...directlyAssigned,
      operation: { kind: "authorize", resource: "project.data", action: "write" },
      expected: { outcome: "allowed" },
      scenarioId: "SC-7ygn",
    },
    {
      ...directlyAssigned,
      operation: { kind: "authorize", resource: "project.data", action: "read" },
      expected: { outcome: "allowed" },
      scenarioId: "SC-7ygn",
    },
    {
      ...directViewer,
      operation: { kind: "authorize", resource: "project.profile", action: "admin" },
      expected: { outcome: "denied" },
      scenarioId: "SC-7ygn",
    },
    {
      ...directViewer,
      operation: { kind: "authorize", resource: "project.profile", action: "write" },
      expected: { outcome: "denied" },
      scenarioId: "SC-7ygn",
    },
    {
      ...directViewer,
      operation: { kind: "authorize", resource: "project.profile", action: "read" },
      expected: { outcome: "allowed" },
      scenarioId: "SC-7ygn",
    },
  ],
  foreignProject: [
    {
      ...projectCommand,
      facts: {
        ...organization,
        projects: [{ ...project, organizationId: otherOrganizationId, status: "ACTIVE" }],
      },
      operation: { kind: "authorize", resource: "project.profile", action: "read" },
      expected: { outcome: "denied" },
      scenarioId: "SC-x9bv",
    },
  ],
  grantDelegation: [
    {
      ...onMember,
      actor: manager,
      facts: limitedManager,
      operation: { kind: "memberAccessGrant", role: "viewer" },
      expected: {
        outcome: "applied",
        role: "viewer",
        grantedBy: manager.userId,
        membershipId: membership.membershipId,
      },
      scenarioId: "SC-ar15",
    },
    {
      ...onMember,
      actor: manager,
      facts: limitedManager,
      operation: { kind: "memberAccessGrant", role: "admin" },
      expected: { outcome: "denied", error: "FORBIDDEN", eventCount: 0 },
      scenarioId: "SC-v9km",
    },
  ],
  grantAdmission: [
    {
      ...onMember,
      actor: manager,
      facts: limitedManager,
      scope: org,
      operation: { kind: "memberAccessGrant", role: "member" },
      expected: { outcome: "applied", role: "member", membershipId: membership.membershipId },
      scenarioId: "SC-ag14",
    },
    {
      ...onMember,
      actor: manager,
      facts: limitedManager,
      operation: { kind: "memberAccessGrant", role: "manager" },
      expected: { outcome: "applied", role: "manager", membershipId: membership.membershipId },
      scenarioId: "SC-ag14",
    },
    {
      ...onMember,
      actor: manager,
      facts: projectCreator,
      operation: { kind: "memberAccessGrant", role: "viewer" },
      expected: { outcome: "denied", error: "FORBIDDEN", eventCount: 0 },
      scenarioId: "SC-ag15",
    },
    {
      ...onMember,
      actor: manager,
      scope: org,
      facts: projectCreator,
      operation: { kind: "memberAccessGrant", role: "member" },
      expected: { outcome: "denied", error: "FORBIDDEN", eventCount: 0 },
      scenarioId: "SC-ag15",
    },
  ],
  roleDelegation: [
    {
      ...projectCommand,
      actor: manager,
      operation: restrictedRole,
      expected: { outcome: "denied", error: "FORBIDDEN", errorPath: ["permissions", "1"] },
      scenarioId: "SC-rb16",
    },
    {
      ...projectCommand,
      actor: manager,
      facts: adminWithViewer,
      operation: restrictedRole,
      expected: { outcome: "denied", error: "FORBIDDEN", errorPath: ["permissions", "1"] },
      scenarioId: "SC-rb16",
    },
  ],
  contributedDelegation: [
    {
      ...projectCommand,
      actor: manager,
      facts: extendedAdmin,
      operation: combinedRole,
      expected: { outcome: "applied" },
      scenarioId: "SC-rb17",
    },
    {
      ...projectCommand,
      actor: manager,
      facts: extendedAdmin,
      scope: otherProject,
      operation: combinedRole,
      expected: { outcome: "denied", error: "FORBIDDEN", errorPath: ["permissions", "1"] },
      scenarioId: "SC-rb17",
    },
  ],
  commandIdentity: [
    {
      ...orgCommand,
      facts: {
        ...organization,
        assignments: [ownerAdmin, managerAdmin, viewer, otherViewer],
        selectedProjectId: project.projectId,
        delivery: { kind: "request", atMs: 12000 },
      },
      operation: {
        kind: "organizationUpdate",
        members: [
          { action: "CHANGE_ROLE", userId: recipient, domain, role: "manager" },
          {
            action: "CHANGE_ROLE",
            userId: recipient,
            domain: `project:${otherProject.projectId}`,
            role: "viewer",
          },
        ],
      },
      expected: { outcome: "replayed", windowMs: 5000, eventCount: 0 },
      scenarioId: "SC-ou37",
    },
  ],
} as const satisfies Record<string, readonly AccessCase[]>;

// The suite currently checks only the structure and scenario links of these examples.
// Move an example to its component group when an executable check consumes it.
export const contractOnlyCases = [
  {
    ...projectCommand,
    actor: manager,
    operation: { kind: "authorize", resource: "project.profile", action: "write" },
    expected: { outcome: "allowed" },
    scenarioId: "SC-rb16",
  },
  {
    ...projectCommand,
    actor: manager,
    facts: adminWithViewer,
    operation: { kind: "authorize", resource: "project.profile", action: "write" },
    expected: { outcome: "allowed" },
    scenarioId: "SC-rb16",
  },
  {
    ...projectCommand,
    actor: manager,
    operation: { kind: "authorize", resource: "project.data", action: "admin" },
    expected: { outcome: "denied" },
    scenarioId: "SC-rb16",
  },
  {
    ...projectCommand,
    actor: manager,
    facts: adminWithViewer,
    operation: { kind: "authorize", resource: "project.data", action: "admin" },
    expected: { outcome: "denied" },
    scenarioId: "SC-rb16",
  },
  {
    ...projectCommand,
    facts: { ...organization, projectStatus: "INACTIVE" },
    operation: { kind: "projectRead" },
    expected: { outcome: "allowed" },
    scenarioId: "SC-m4y7",
  },
  {
    ...projectCommand,
    facts: { ...organization, projectStatus: "closed", selectedProjectId: project.projectId },
    operation: { kind: "projectRead" },
    expected: { outcome: "hidden" },
    scenarioId: "SC-c8u3",
  },
  {
    ...orgCommand,
    facts: roster,
    operation: { kind: "organizationMembers", first: 2 },
    expected: {
      outcome: "allowed",
      totalCount: 3,
      ownerId: owner.userId,
      membershipIds: [
        ownerMembership.membershipId,
        managerMembership.membershipId,
        membership.membershipId,
      ],
    },
    scenarioId: "SC-om13",
  },
  {
    ...orgCommand,
    actor: { userId: recipient },
    facts: roster,
    operation: { kind: "organizationMembers", first: 2 },
    expected: { outcome: "denied" },
    scenarioId: "SC-om14",
  },
  {
    actor: owner,
    target: null,
    scope: null,
    facts: {},
    operation: { kind: "organizationCreate", name: "store", displayName: "Store" },
    expected: { outcome: "applied", ownerId: owner.userId, role: "admin" },
    scenarioId: "SC-oc16",
  },
  {
    ...orgCommand,
    actor: manager,
    facts: limitedManager,
    operation: { kind: "organizationUpdate", members: [grant] },
    expected: { outcome: "applied", applied: [true], auditPositions: [0] },
    scenarioId: "SC-ou25",
  },
  {
    ...orgCommand,
    actor: manager,
    facts: limitedManager,
    operation: { kind: "organizationUpdate", fields: { displayName: "Store" }, members: [grant] },
    expected: {
      outcome: "denied",
      applied: [false, false],
      error: "FORBIDDEN",
      errorPath: ["operations", "fields"],
      eventCount: 0,
    },
    scenarioId: "SC-ou25",
  },
  {
    ...orgCommand,
    facts: {
      ...organization,
      assignments: [ownerAdmin, managerAdmin, viewer, otherViewer],
      logoId: oldLogo,
      failureAtPosition: 2,
    },
    operation: {
      kind: "organizationUpdate",
      fields: { displayName: "Shop", logoId: newLogo },
      members: [
        { action: "CHANGE_ROLE", userId: recipient, domain, role: "manager" },
        {
          action: "CHANGE_ROLE",
          userId: recipient,
          domain: `project:${otherProject.projectId}`,
          role: "manager",
        },
      ],
    },
    expected: {
      outcome: "rolledBack",
      applied: [false, false, false],
      auditPositions: [],
      eventCount: 0,
      logoId: oldLogo,
      preservedIds: [viewer.assignmentId, otherViewer.assignmentId],
      errorPath: ["operations", "members", "1", "changeRole"],
    },
    scenarioId: "SC-ou26",
  },
  {
    ...orgCommand,
    facts: { ...organization, accountEmail: invite.email },
    operation: {
      kind: "organizationUpdate",
      fields: { displayName: "New name" },
      members: [
        { action: "CHANGE_ROLE", userId: manager.userId, domain: "org", role: "admin" },
        { action: "INVITE", ...invite },
      ],
    },
    expected: {
      outcome: "applied",
      applied: [true, false, true],
      auditPositions: [0, 2],
      eventCount: 1,
    },
    scenarioId: "SC-ou33",
  },
  {
    ...orgCommand,
    actor: manager,
    facts: { ...organization, proposal },
    operation: {
      kind: "organizationUpdate",
      proposalId: proposal.id,
      members: [{ action: "REMOVE", userId: manager.userId }],
    },
    expected: {
      outcome: "conflict",
      error: "FORBIDDEN",
      ownerId: owner.userId,
      applied: [false, false],
      eventCount: 0,
    },
    scenarioId: "SC-ou29",
  },
  {
    ...orgCommand,
    actor: lastAdmin.actor,
    facts: {
      memberships: [ownerMembership, ...lastAdmin.facts.memberships],
      assignments: [ownerAdmin, ...lastAdmin.facts.assignments],
      customRoles: lastAdmin.facts.customRoles,
    },
    operation: {
      kind: "organizationUpdate",
      members: [
        { action: "CHANGE_ROLE", userId: owner.userId, domain: "org", role: "member" },
        { action: "CHANGE_ROLE", userId: manager.userId, domain: "org", role: "member" },
      ],
    },
    expected: {
      outcome: "conflict",
      applied: [false, false],
      preservedIds: [ownerAdmin.assignmentId, managerAdmin.assignmentId],
      eventCount: 0,
    },
    scenarioId: "SC-ou29",
  },
  {
    ...orgCommand,
    target: manager.userId,
    actor: manager,
    facts: { ...organization, proposal },
    operation: { kind: "ownership", proposalId: proposal.id },
    expected: {
      outcome: "applied",
      ownerId: manager.userId,
      preservedIds: [
        ownerMembership.membershipId,
        managerMembership.membershipId,
        ownerAdmin.assignmentId,
        managerAdmin.assignmentId,
      ],
    },
    scenarioId: "SC-ow11",
  },
  {
    ...orgCommand,
    target: owner.userId,
    operation: { kind: "proposeOwnership", recipientId: owner.userId },
    expected: {
      outcome: "denied",
      error: "INVALID_TRANSFER",
      ownerId: owner.userId,
      eventCount: 0,
    },
    scenarioId: "SC-ow12",
  },
  {
    ...orgCommand,
    actor: manager,
    target: manager.userId,
    facts: lastAdmin.facts,
    operation: { kind: "proposeOwnership", recipientId: manager.userId },
    expected: {
      outcome: "denied",
      preservedIds: [managerMembership.membershipId, managerAdmin.assignmentId],
      eventCount: 0,
    },
    scenarioId: "SC-ow12",
  },
  {
    ...orgCommand,
    actor: manager,
    target: owner.userId,
    facts: { ...organization },
    operation: { kind: "proposeOwnership", recipientId: owner.userId },
    expected: {
      outcome: "denied",
      error: "INVALID_TRANSFER",
      ownerId: owner.userId,
      eventCount: 0,
    },
    scenarioId: "SC-ow12",
  },
  {
    ...orgCommand,
    target: recipient,
    facts: {
      ...organization,
      memberships: [ownerMembership, managerMembership],
      accountEmail: invite.email,
    },
    operation: { kind: "memberInvite", ...invite },
    expected: { outcome: "applied", roles: invite.roles, role: "member", eventCount: 1 },
    scenarioId: "SC-mi18",
  },
  {
    ...orgCommand,
    target: recipient,
    facts: { ...organization, accountEmail: invite.email },
    operation: { kind: "memberInvite", ...invite },
    expected: {
      outcome: "conflict",
      error: "USER_ALREADY_MEMBER",
      membershipId: membership.membershipId,
    },
    scenarioId: "SC-mi20",
  },
  {
    ...onMember,
    target: owner.userId,
    operation: { kind: "memberAccessGrant", role: "viewer" },
    expected: { outcome: "denied", error: "FORBIDDEN", eventCount: 0 },
    scenarioId: "SC-ag11",
  },
  {
    ...onMember,
    facts: { ...organization, assignments: [ownerAdmin, managerAdmin, viewer] },
    operation: { kind: "memberAccessGrant", role: "viewer" },
    expected: { outcome: "unchanged", assignmentId: viewer.assignmentId, eventCount: 0 },
    scenarioId: "SC-q6ft",
  },
  {
    ...onMember,
    facts: { ...organization, assignments: [ownerAdmin, managerAdmin, viewer] },
    operation: { kind: "memberAccessGrant", role: "manager" },
    expected: {
      outcome: "conflict",
      assignmentId: viewer.assignmentId,
      role: "viewer",
      eventCount: 0,
    },
    scenarioId: "SC-ar16",
  },
  {
    ...onMember,
    facts: { ...organization, priorGrant, delivery: { kind: "request", atMs: 5100 } },
    operation: { kind: "memberAccessGrant", role: "viewer" },
    expected: {
      outcome: "replayed",
      assignmentId: viewer.assignmentId,
      member: null,
      eventCount: 0,
    },
    scenarioId: "SC-ag17",
  },
  {
    ...onMember,
    facts: { ...organization, priorGrant, delivery: { kind: "request", atMs: 9900 } },
    operation: { kind: "memberAccessGrant", role: "viewer" },
    expected: { outcome: "applied", newAssignment: true, grantedBy: owner.userId, eventCount: 1 },
    scenarioId: "SC-ag17",
  },
  {
    ...onMember,
    facts: {
      ...organization,
      priorGrant,
      delivery: { kind: "redelivery", atMs: 10100 },
      assignments: [
        ownerAdmin,
        managerAdmin,
        { ...viewer, assignmentId: "018f8f6d-7980-7000-9000-000000000047" },
      ],
    },
    operation: { kind: "memberAccessGrant", role: "viewer" },
    expected: {
      outcome: "replayed",
      assignmentId: viewer.assignmentId,
      member: null,
      eventCount: 0,
    },
    scenarioId: "SC-ag17",
  },
  {
    ...onMember,
    facts: { ...organization, assignments: [ownerAdmin, managerAdmin, viewer, orgMember] },
    operation: { kind: "memberRoleChange", role: "manager" },
    expected: {
      outcome: "applied",
      assignmentId: viewer.assignmentId,
      role: "manager",
      preservedIds: [orgMember.assignmentId],
    },
    scenarioId: "SC-mc18",
  },
  {
    ...onMember,
    actor: manager,
    target: manager.userId,
    facts: {
      ...organization,
      assignments: [ownerAdmin, managerAdmin, projectManager],
    },
    operation: { kind: "memberRoleChange", role: "admin" },
    expected: { outcome: "denied", preservedIds: [projectManager.assignmentId], eventCount: 0 },
    scenarioId: "SC-mc12",
  },
  {
    ...lastAdmin,
    operation: { kind: "memberRoleChange", role: "member" },
    scenarioId: "SC-mc14",
  },
  {
    ...lastAdmin,
    operation: { kind: "memberAccessRemove" },
    scenarioId: "SC-d8lp",
  },
  {
    ...lastAdmin,
    operation: { kind: "memberRemove" },
    scenarioId: "SC-mr15",
  },
  {
    ...onMember,
    scope: org,
    actor: manager,
    target: owner.userId,
    operation: { kind: "memberRoleChange", role: "member" },
    expected: {
      outcome: "denied",
      error: "CANNOT_CHANGE_OWNER_ROLE",
      preservedIds: [ownerAdmin.assignmentId],
    },
    scenarioId: "SC-mc13",
  },
  {
    ...onMember,
    actor: manager,
    target: owner.userId,
    facts: {
      ...organization,
      assignments: [ownerAdmin, managerAdmin, { ...viewer, userId: owner.userId, role: "admin" }],
    },
    operation: { kind: "memberRoleChange", role: "viewer" },
    expected: {
      outcome: "applied",
      role: "viewer",
      assignmentId: viewer.assignmentId,
      ownerId: owner.userId,
      preservedIds: [ownerAdmin.assignmentId],
    },
    scenarioId: "SC-mc21",
  },
  {
    ...onMember,
    facts: { ...organization, assignments: [ownerAdmin, managerAdmin, viewer, otherViewer] },
    operation: { kind: "memberAccessRemove" },
    expected: {
      outcome: "applied",
      removedIds: [viewer.assignmentId],
      preservedIds: [membership.membershipId, otherViewer.assignmentId],
    },
    scenarioId: "SC-ma17",
  },
  {
    ...onMember,
    facts: {
      ...organization,
      assignments: [ownerAdmin, managerAdmin, { ...viewer, role: "admin" }],
    },
    operation: { kind: "memberAccessRemove" },
    expected: {
      outcome: "applied",
      removedIds: [viewer.assignmentId],
      preservedIds: [membership.membershipId],
    },
    scenarioId: "SC-ma16",
  },
  {
    ...orgCommand,
    target: recipient,
    facts: {
      ...organization,
      assignments: [ownerAdmin, managerAdmin, orgMember, viewer, otherViewer],
    },
    operation: { kind: "memberRemove" },
    expected: {
      outcome: "applied",
      removedIds: [
        membership.membershipId,
        orgMember.assignmentId,
        viewer.assignmentId,
        otherViewer.assignmentId,
      ],
    },
    scenarioId: "SC-mr18",
  },
  {
    ...orgCommand,
    facts: {
      ...organization,
      projects: [
        { ...project, status: "ACTIVE" },
        { ...otherProject, status: "INACTIVE" },
      ],
    },
    operation: { kind: "organizationDelete" },
    expected: {
      outcome: "applied",
      closedIds: [organizationId, project.projectId, otherProject.projectId],
    },
    scenarioId: "SC-od24",
  },
  {
    ...orgCommand,
    actor: { userId: instanceOperator },
    facts: {
      ...organization,
      operatorId: instanceOperator,
      deletionRequest: { id: deletionRequestId, generation: 1, held: true },
    },
    operation: { kind: "restoreTenant", requestId: deletionRequestId },
    expected: {
      outcome: "applied",
      generation: 2,
      suspended: true,
      preservedIds: [ownerMembership.membershipId, ownerAdmin.assignmentId],
    },
    scenarioId: "SC-dr12",
  },
  {
    ...orgCommand,
    actor: manager,
    facts: { ...organization, selectedProjectId: otherProject.projectId },
    operation: { kind: "projectCreate", name: "shop", displayName: "Shop" },
    expected: { outcome: "applied", role: "admin", eventCount: 1 },
    scenarioId: "SC-u2m6",
  },
  {
    ...orgCommand,
    actor: manager,
    facts: { ...organization, removeCreatorBeforeConfirmation: true },
    operation: { kind: "projectCreate", name: "shop", displayName: "Shop" },
    expected: {
      outcome: "applied",
      removedIds: [managerMembership.membershipId, managerAdmin.assignmentId],
      projectVisibleToCreator: false,
      eventCount: 1,
    },
    scenarioId: "SC-pc12",
  },
  {
    ...orgCommand,
    actor: manager,
    facts: {
      ...organization,
      removeCreatorBeforeConfirmation: true,
      closeParentBeforeConfirmation: true,
    },
    operation: { kind: "projectCreate", name: "shop", displayName: "Shop" },
    expected: {
      outcome: "hidden",
      projectVisibleToCreator: false,
      mediaGroupRemoved: true,
      eventCount: 0,
    },
    scenarioId: "SC-pc13",
  },
  {
    ...projectCommand,
    facts: {
      ...organization,
      selectedProjectId: project.projectId,
      assignments: [ownerAdmin, managerAdmin, viewer],
    },
    operation: { kind: "projectUpdate", name: "new-shop", displayName: "New shop" },
    expected: { outcome: "applied", preservedIds: [project.projectId, viewer.assignmentId] },
    scenarioId: "SC-pc11",
  },
  {
    ...projectCommand,
    facts: {
      ...organization,
      selectedProjectId: otherProject.projectId,
      assignments: [ownerAdmin, managerAdmin, viewer, otherViewer],
    },
    operation: { kind: "projectDelete" },
    expected: {
      outcome: "applied",
      closedIds: [project.projectId],
      removedIds: [viewer.assignmentId],
      preservedIds: [membership.membershipId, otherProject.projectId, otherViewer.assignmentId],
    },
    scenarioId: "SC-j4n9",
  },
  {
    ...projectCommand,
    operation: {
      kind: "roleCreate",
      name: "operator",
      displayName: "Operator",
      permissions: [readData, writeProfile],
    },
    expected: { outcome: "applied", permissions: [readData, writeProfile] },
    scenarioId: "SC-rc18",
  },
  {
    ...onRole,
    operation: {
      kind: "roleUpdate",
      roleId: operator.roleId,
      permissions: [{ resource: "project.apps", action: "read" }],
    },
    expected: {
      outcome: "applied",
      permissions: [{ resource: "project.apps", action: "read" }],
      preservedIds: roleAndAssignmentIds,
    },
    scenarioId: "SC-ru16",
  },
  {
    ...onRole,
    operation: { kind: "roleUpdate", roleId: operator.roleId, displayName: "New label" },
    expected: {
      outcome: "applied",
      permissions: [readData, writeProfile],
      preservedIds: roleAndAssignmentIds,
    },
    scenarioId: "SC-ru21",
  },
  {
    ...onRole,
    operation: { kind: "roleUpdate", roleId: operator.roleId, permissions: [] },
    expected: { outcome: "applied", permissions: [], preservedIds: roleAndAssignmentIds },
    scenarioId: "SC-ru21",
  },
  {
    ...onRole,
    facts: {
      ...onRole.facts,
      assignments: [ownerAdmin, managerAdmin, recipientOperator, otherViewer],
    },
    operation: { kind: "roleDelete", roleId: operator.roleId },
    expected: {
      outcome: "applied",
      removedIds: [operator.roleId, recipientOperator.assignmentId],
      preservedIds: [membership.membershipId, otherViewer.assignmentId],
    },
    scenarioId: "SC-rd15",
  },
  {
    ...onMember,
    facts: {
      ...organization,
      assignments: [ownerAdmin, managerAdmin, viewer],
      priorGrant: { ...priorGrant, historyDeleted: false },
      delivery: { kind: "redelivery", atMs: 5000 },
    },
    operation: { kind: "memberAccessGrant", role: "viewer" },
    expected: { outcome: "replayed", assignmentId: viewer.assignmentId, eventCount: 0 },
    scenarioId: "SC-ar18",
  },
] as const satisfies readonly AccessCase[];

export const accessCases: readonly AccessCase[] = [
  ...Object.values(componentCases).flat(),
  ...contractOnlyCases,
];
