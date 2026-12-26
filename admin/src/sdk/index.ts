/**
 * `zaytra/admin` is the Admin SDK: the only surface that the client's module UI imports.
 * The extension contract, the module SDK and its hooks, shared singletons and the ui-kit. The shell imports the SDK
 * the same way as modules; the code here does not depend on Next or shell internals (`@/*`).
 */
export {
  ADMIN_MODULES_PUBLIC_PATH,
  ADMIN_NAVIGATION_DOMAINS,
  ADMIN_SDK_VERSION,
  DEFAULT_SDK_VERSION_RANGE,
  defineAdminModule,
  satisfiesSdkVersion,
} from "../../../packages/admin-contract/src/descriptor";
export type {
  AdminExtensionDefinitionInput,
  AdminExtensionDescriptor,
  AdminExtensionIcon,
  AdminExtensionModal,
  AdminExtensionNavigation,
  AdminExtensionOwner,
  AdminExtensionPage,
  AdminExtensionSlot,
  AdminModuleConfigInput,
  AdminRemote,
  AdminSlotDeclaration,
} from "../../../packages/admin-contract/src/descriptor";
export { ADMIN_SLOTS, ADMIN_SLOT_NAMES } from "./contracts";
export type * from "./contracts";
export {
  AdminSdkProvider,
  useAdminContext,
  useAdminGraphql,
  useOrganizationContext,
  useOperatorContext,
  useProjectContext,
  useAdminModals,
  useAdminNavigation,
  useAdminNotifications,
  useAdminSdk,
  useGrantedScopes,
  usePermission,
} from "./context";
export {
  ADMIN_SHARED_MODULES,
  ADMIN_SHARED_VERSIONS,
  sharedPackageName,
  type AdminSharedModule,
} from "../../../packages/admin-contract/src/shared";
export * from "./ui/shadcn";
export * from "./ui/controls";
export * from "./ui/confirm";
export * from "./ui/danger-zone";
export * from "./ui/data-table";
export * from "./ui/empty-state";
export * from "./ui/field-label";
export * from "./ui/form-row";
export * from "./ui/info-note";
export * from "./ui/record-fields";
export * from "./ui/section";
export * from "./ui/toast";
export { formatAdminMessage, isAdminMessageId, LocalizedMessage } from "./ui/localized-message";
export type { LocalizedMessageProps } from "./ui/localized-message";
