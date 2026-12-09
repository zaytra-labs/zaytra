import { createModalStackHook } from "@/layouts/modals";
import type { IModalStackPayload } from "@/layouts/modals/types";
import type { ApiNotificationTemplateVariable, NotificationChannel } from "@/graphql/types";

export const NOTIFICATION_TEMPLATE_MODAL_TYPE = "system-notification-template";

export interface NotificationTemplateModalPayload extends IModalStackPayload {
  definitionKey: string;
  title: string;
  allowedChannels: NotificationChannel[];
  variables: ApiNotificationTemplateVariable[];
  onSaved?: () => void | Promise<void>;
}

export const useNotificationTemplateModal = createModalStackHook(NOTIFICATION_TEMPLATE_MODAL_TYPE);

declare module "@/layouts/modals" {
  interface ModalStackPayloads {
    [NOTIFICATION_TEMPLATE_MODAL_TYPE]: NotificationTemplateModalPayload;
  }
}
