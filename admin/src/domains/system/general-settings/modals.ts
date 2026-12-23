import type { ApiProject } from "@/graphql/types";
import { createModalStackHook } from "@/layouts/modals";
import type { IModalStackPayload } from "@/layouts/modals/types";

export const EDIT_PROJECT_SETTINGS_MODAL_TYPE = "general-settings-edit-project-settings";

export interface EditProjectSettingsModalPayload extends IModalStackPayload {
  project: ApiProject;
  onSaved?: () => Promise<unknown> | unknown;
}

export const useEditProjectSettingsModal = createModalStackHook(EDIT_PROJECT_SETTINGS_MODAL_TYPE);

declare module "@/layouts/modals" {
  interface ModalStackPayloads {
    [EDIT_PROJECT_SETTINGS_MODAL_TYPE]: EditProjectSettingsModalPayload;
  }
}
