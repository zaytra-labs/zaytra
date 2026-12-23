import type { MessageDescriptor } from "react-intl";

/** What each built-in capability allows; extension capabilities show their key only. */
export const CAPABILITY_DESCRIPTIONS: Record<string, MessageDescriptor> = {
  "directory:read": {
    id: "admin.ops.capability.directoryRead",
    defaultMessage: "Search the organization directory",
  },
  "profiles:read": {
    id: "admin.ops.capability.profilesRead",
    defaultMessage: "Read technical profiles",
  },
  "resources:read": {
    id: "admin.ops.capability.resourcesRead",
    defaultMessage: "Read organization entitlements and usage",
  },
  "health:read": {
    id: "admin.ops.capability.healthRead",
    defaultMessage: "Read health and workflow runs",
  },
  "audit:read": { id: "admin.ops.capability.auditRead", defaultMessage: "Read the platform audit" },
  "holds:manage": {
    id: "admin.ops.capability.holdsManage",
    defaultMessage: "Set and clear operator holds",
  },
  "owners:invite": {
    id: "admin.ops.capability.ownersInvite",
    defaultMessage: "Invite organization owners",
  },
  "organizations:restore": {
    id: "admin.ops.capability.organizationsRestore",
    defaultMessage: "Restore tenants within recovery",
  },
  "profiles:write": {
    id: "admin.ops.capability.profilesWrite",
    defaultMessage: "Edit and publish technical profiles",
  },
  "overrides:write": {
    id: "admin.ops.capability.overridesWrite",
    defaultMessage: "Assign profiles and overrides",
  },
  "snapshots:retry": {
    id: "admin.ops.capability.snapshotsRetry",
    defaultMessage: "Retry limit delivery",
  },
  "users:block": { id: "admin.ops.capability.usersBlock", defaultMessage: "Block platform users" },
  "sessions:revoke": {
    id: "admin.ops.capability.sessionsRevoke",
    defaultMessage: "Revoke sessions",
  },
  "ownership:transfer": {
    id: "admin.ops.capability.ownershipTransfer",
    defaultMessage: "Propose a new organization owner",
  },
  "workflows:disclose": {
    id: "admin.ops.capability.workflowsDisclose",
    defaultMessage: "Disclose redacted run payloads",
  },
  "operators:manage": {
    id: "admin.ops.capability.operatorsManage",
    defaultMessage: "Manage operators",
  },
  "settings:write": {
    id: "admin.ops.capability.settingsWrite",
    defaultMessage: "Change instance settings",
  },
  "maintenance:manage": {
    id: "admin.ops.capability.maintenanceManage",
    defaultMessage: "Turn maintenance on and off",
  },
  "organizations:delete": {
    id: "admin.ops.capability.organizationsDelete",
    defaultMessage: "Request tenant deletion",
  },
};
