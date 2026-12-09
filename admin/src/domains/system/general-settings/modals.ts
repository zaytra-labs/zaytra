import type { ApiProject } from "@/graphql/types";
import { createModalStackHook } from "@/layouts/modals";
import type { IModalStackPayload } from "@/layouts/modals/types";
import type { ProjectSettingsSection } from "./types";

export type { ProjectSettingsSection } from "./types";

export const EDIT_PROJECT_SETTINGS_MODAL_TYPE = "general-settings-edit-project-settings";
export const EDIT_PROJECT_DEFAULTS_MODAL_TYPE = "general-settings-edit-project-defaults";
export const ADD_PROJECT_LANGUAGE_MODAL_TYPE = "general-settings-add-project-language";

export interface EditProjectSettingsModalPayload extends IModalStackPayload {
  section: ProjectSettingsSection;
  project: ApiProject;
  onSaved?: () => Promise<unknown> | unknown;
}

export const useEditProjectSettingsModal = createModalStackHook(EDIT_PROJECT_SETTINGS_MODAL_TYPE);

export interface EditProjectDefaultsModalPayload extends IModalStackPayload {
  project: ApiProject;
  onSaved?: () => Promise<unknown> | unknown;
}

export const useEditProjectDefaultsModal = createModalStackHook(EDIT_PROJECT_DEFAULTS_MODAL_TYPE);

export interface AddProjectLanguageModalPayload extends IModalStackPayload {
  project: ApiProject;
  onSaved?: () => Promise<unknown> | unknown;
}

export const useAddProjectLanguageModal = createModalStackHook(ADD_PROJECT_LANGUAGE_MODAL_TYPE);

declare module "@/layouts/modals" {
  interface ModalStackPayloads {
    [EDIT_PROJECT_SETTINGS_MODAL_TYPE]: EditProjectSettingsModalPayload;
    [EDIT_PROJECT_DEFAULTS_MODAL_TYPE]: EditProjectDefaultsModalPayload;
    [ADD_PROJECT_LANGUAGE_MODAL_TYPE]: AddProjectLanguageModalPayload;
  }
}
