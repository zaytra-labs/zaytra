/**
 * Standard submit button labels. The texts come from intl (scope `core`).
 * Arbitrary labels are not allowed: choose the kind by the meaning of the action. The exception is
 * lifecycle operations with an action-specific label ("Block user"): `IModalFrameSubmit.label`.
 */
export const SUBMIT_KINDS = {
  /** Saving changes to an existing entity */
  save: "admin.core.modalFrame.submit.save",
  /** Creating a new entity */
  create: "admin.core.modalFrame.submit.create",
  /** Applying a draft without contacting the server */
  apply: "admin.core.modalFrame.submit.apply",
  /** Confirming and closing when there is nothing to save */
  done: "admin.core.modalFrame.submit.done",
  /** Confirming an action on an entity (status change, lifecycle operation) */
  confirm: "admin.core.modalFrame.submit.confirm",
  /** Irreversible deletion: the button is rendered as dangerous */
  delete: "admin.core.modalFrame.submit.delete",
} as const;

export type SubmitKind = keyof typeof SUBMIT_KINDS;
