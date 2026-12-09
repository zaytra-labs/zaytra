// ============================================================================
// Components
// ============================================================================
export { ModalStack } from "./components/modals";
export { ModalStackItem } from "./components/modal";
export { ModalStackProvider } from "./components/provider";
export { ModalLayout } from "./components/modal-layout";
export { ModalHeader } from "./components/modal-header";
export { ModalFrame } from "./components/modal-frame";
export { EntityDetailModalShell } from "./components/entity-detail-modal-shell";
export type { IEntityDetailModalShellProps } from "./components/entity-detail-modal-shell";
export { EntitySectionModal, REVISION_CONFLICT_CODE } from "./components/entity-section-modal";
export type {
  IEntitySectionModalContext,
  IEntitySectionModalProps,
  IEntitySectionQuery,
  IEntitySectionSaveResult,
  IEntitySectionUserError,
} from "./components/entity-section-modal";
export { ApplyDraftModal } from "./components/apply-draft-modal";
export type { IApplyDraftModalProps, IApplyDraftPayload } from "./components/apply-draft-modal";
export { ModalStateAlerts } from "./components/modal-state-alerts";
export { SUBMIT_KINDS } from "./components/submit-kind";
export type { SubmitKind } from "./components/submit-kind";
export type {
  IModalFrameProps,
  IModalFrameSubmit,
  ModalFrameSize,
  ModalFrameStatus,
} from "./components/modal-frame";

// ============================================================================
// Registry
// ============================================================================
export { MODAL_SCOPE_PRESETS } from "./registry/scope-presets";
export {
  modalStackRegistry,
  registerModalStackItem,
  registerModalStackItems,
} from "./registry/modal-registry";

// ============================================================================
// Store
// ============================================================================
export { useModalStackStore } from "./store/modals";

// ============================================================================
// Hooks
// ============================================================================
export { useModalStackContext } from "./hooks/use-modal-context";
export { useCopyAdminUrl } from "./hooks/use-copy-admin-url";
export { useModalStack, useModalStackItem, createModalStackHook } from "./hooks/use-modal";
export { useModalForm } from "./hooks/use-modal-form";
export type {
  IModalFormErrors,
  IModalFormResult,
  ModalFormSuccessMessage,
  IUseModalFormOptions,
  IUseModalFormReturn,
} from "./hooks/use-modal-form";

// ============================================================================
// Forms
// ============================================================================
export { mapServerErrors } from "./forms/server-errors";
export type {
  IMapServerErrorsOptions,
  IMappedServerErrors,
  IServerUserError,
} from "./forms/server-errors";

// ============================================================================
// Types
// ============================================================================
export type { ModalPayloadOf } from "./types";
export type { IModalStackOpenOptions, IModalUrlCodec, ModalUrlValue } from "./types";
export { createModalUrlCodec } from "./url/projection";

/**
 * Registry of payload shapes by modal `type`. Domains augment it:
 *
 * declare module "@/layouts/modals" {
 *   interface ModalStackPayloads {
 *     [PRODUCT_MODAL_TYPE]: ProductModalPayload;
 *   }
 * }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface ModalStackPayloads {}
