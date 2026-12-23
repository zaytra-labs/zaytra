/**
 * Named sets of intl scopes for registering modals.
 * The registry does not list scopes manually: a modal picks a set by domain.
 * The `core` scope is always included (in `ModalStackItem`).
 */
export const MODAL_SCOPE_PRESETS = {
  system: ["system", "media", "apps"],
  workspace: ["workspace", "media"],
  profile: ["profile", "media", "auth"],
  ops: ["ops"],
} as const satisfies Record<string, readonly string[]>;
