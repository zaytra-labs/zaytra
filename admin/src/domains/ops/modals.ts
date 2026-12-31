import { createModalStackHook } from "@/layouts/modals";
import type { IModalStackPayload } from "@/layouts/modals/types";

export const OPS_INVITE_OWNER_MODAL = "ops-invite-owner";
export const OPS_HOLD_MODAL = "ops-hold";
export const OPS_PROPOSE_OWNER_MODAL = "ops-propose-owner";
export const OPS_CREATE_PROFILE_MODAL = "ops-create-profile";
export const OPS_INVITE_OPERATOR_MODAL = "ops-invite-operator";

export interface OpsHoldModalPayload extends IModalStackPayload {
  organizationId: string;
  projectId?: string | null;
  /** Organization or project handle shown in the title. */
  name: string;
  /** Clear the operator hold instead of setting it. */
  clear: boolean;
}

export interface OpsProposeOwnerModalPayload extends IModalStackPayload {
  organizationId: string;
  name: string;
}

declare module "@/layouts/modals" {
  interface ModalStackPayloads {
    [OPS_INVITE_OWNER_MODAL]: IModalStackPayload;
    [OPS_HOLD_MODAL]: OpsHoldModalPayload;
    [OPS_PROPOSE_OWNER_MODAL]: OpsProposeOwnerModalPayload;
    [OPS_CREATE_PROFILE_MODAL]: IModalStackPayload;
    [OPS_INVITE_OPERATOR_MODAL]: IModalStackPayload;
  }
}

export const useInviteOwnerModal = createModalStackHook(OPS_INVITE_OWNER_MODAL);
export const useHoldModal = createModalStackHook(OPS_HOLD_MODAL);
export const useProposeOwnerModal = createModalStackHook(OPS_PROPOSE_OWNER_MODAL);
export const useCreateProfileModal = createModalStackHook(OPS_CREATE_PROFILE_MODAL);
export const useInviteOperatorModal = createModalStackHook(OPS_INVITE_OPERATOR_MODAL);
