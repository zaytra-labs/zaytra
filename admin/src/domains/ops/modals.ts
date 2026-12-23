import { createModalStackHook } from "@/layouts/modals";
import type { IModalStackPayload } from "@/layouts/modals/types";
import type { OpsRedactedPayload } from "@/graphql/ops-types";

export const OPS_INVITE_OWNER_MODAL = "ops-invite-owner";
export const OPS_HOLD_MODAL = "ops-hold";
export const OPS_PROPOSE_OWNER_MODAL = "ops-propose-owner";
export const OPS_CREATE_PROFILE_MODAL = "ops-create-profile";
export const OPS_INVITE_OPERATOR_MODAL = "ops-invite-operator";
export const OPS_DISCLOSE_PAYLOAD_MODAL = "ops-disclose-payload";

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

/** A payload read for an audit reason; it is never cached. */
export interface OpsDisclosure {
  /** `null` when the payload is no longer retained. */
  payload: OpsRedactedPayload | null;
  reason: string;
  /** ISO time of the read. */
  at: string;
}

export interface OpsDisclosePayloadModalPayload extends IModalStackPayload {
  runId: string;
  onDisclosed: (disclosure: OpsDisclosure) => void;
}

declare module "@/layouts/modals" {
  interface ModalStackPayloads {
    [OPS_INVITE_OWNER_MODAL]: IModalStackPayload;
    [OPS_HOLD_MODAL]: OpsHoldModalPayload;
    [OPS_PROPOSE_OWNER_MODAL]: OpsProposeOwnerModalPayload;
    [OPS_CREATE_PROFILE_MODAL]: IModalStackPayload;
    [OPS_INVITE_OPERATOR_MODAL]: IModalStackPayload;
    [OPS_DISCLOSE_PAYLOAD_MODAL]: OpsDisclosePayloadModalPayload;
  }
}

export const useInviteOwnerModal = createModalStackHook(OPS_INVITE_OWNER_MODAL);
export const useHoldModal = createModalStackHook(OPS_HOLD_MODAL);
export const useProposeOwnerModal = createModalStackHook(OPS_PROPOSE_OWNER_MODAL);
export const useCreateProfileModal = createModalStackHook(OPS_CREATE_PROFILE_MODAL);
export const useInviteOperatorModal = createModalStackHook(OPS_INVITE_OPERATOR_MODAL);
export const useDisclosePayloadModal = createModalStackHook(OPS_DISCLOSE_PAYLOAD_MODAL);
