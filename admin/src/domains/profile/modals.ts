import { createModalStackHook } from "@/layouts/modals";
import type { IModalStackPayload } from "@/layouts/modals/types";
import type { LocaleCode } from "@/graphql/types";
import type { IServerFormResult } from "@/ui-kit/server-form";

// Modal type constants
export const EDIT_PROFILE_MODAL_TYPE = "profile-edit-profile";
export const CHANGE_EMAIL_MODAL_TYPE = "profile-change-email";
export const CHANGE_PASSWORD_MODAL_TYPE = "profile-change-password";

// Payload interfaces
export interface IEditProfileModalPayload extends IModalStackPayload {
  userId: string;
  firstName: string;
  lastName: string;
  currentAvatar?: string | null;
  currentAvatarId?: string | null;
  locale: LocaleCode;
  onSave?: (values: {
    firstName: string;
    lastName: string;
    avatarId?: string | null;
    locale: LocaleCode;
  }) => Promise<IServerFormResult | void> | IServerFormResult | void;
}

export interface IChangeEmailModalPayload extends IModalStackPayload {
  currentEmail: string;
  onChange?: () => void;
}

export interface IChangePasswordModalPayload extends IModalStackPayload {
  /** `set` adds a password to an account without one, so there is no current password to ask for. */
  action: "change" | "set";
  onChange?: () => void;
}

// Create typed hooks
export const useEditProfileModal = createModalStackHook(EDIT_PROFILE_MODAL_TYPE);
export const useChangeEmailModal = createModalStackHook(CHANGE_EMAIL_MODAL_TYPE);
export const useChangePasswordModal = createModalStackHook(CHANGE_PASSWORD_MODAL_TYPE);

// Declare module augmentation for type safety
declare module "@/layouts/modals" {
  interface ModalStackPayloads {
    [EDIT_PROFILE_MODAL_TYPE]: IEditProfileModalPayload;
    [CHANGE_EMAIL_MODAL_TYPE]: IChangeEmailModalPayload;
    [CHANGE_PASSWORD_MODAL_TYPE]: IChangePasswordModalPayload;
  }
}
