import type { Notifications } from "@zaytra/broker-contracts";
import { parseE164Phone } from "@zaytra/phone";
import { BaseScript } from "../../kernel/BaseScript.js";
import { adminUserErrors, type AdminUserError } from "../shared/adminScriptSupport.js";
import { RequireNotificationsAccess } from "../shared/notificationsAccess.js";

type NotificationSendTestParams = Omit<
  Notifications.SendTestNotificationParams,
  "projectId" | "organizationId"
>;
type NotificationSendTestResult = Notifications.EnqueueNotificationResult;

export interface NotificationSendTestScriptResult {
  workflow?: NotificationSendTestResult;
  userErrors: AdminUserError[];
}

export class NotificationSendTestScript extends BaseScript<
  NotificationSendTestParams,
  NotificationSendTestScriptResult
> {
  /** Sends the definition's sample data to the entered recipient. */
  @RequireNotificationsAccess("write")
  protected async execute(params: NotificationSendTestParams) {
    this.definitions.get(params.key);
    let recipient = params.recipient;
    if (params.channel === "SMS" && recipient.phone !== undefined) {
      const phone = parseE164Phone(recipient.phone);
      if (!phone) {
        throw new Error("RECIPIENT_PHONE_INVALID");
      }
      recipient = { ...recipient, phone: phone.e164 };
    }
    const result = await this.services.broker.call<
      Notifications.EnqueueNotificationResult,
      Notifications.SendTestNotificationParams
    >("notifications.sendTest", {
      ...params,
      recipient,
      projectId: this.context.project.id,
      organizationId: this.context.project.organizationId,
    });
    return { workflow: result, userErrors: [] };
  }

  protected handleError(error: unknown): NotificationSendTestScriptResult {
    return { workflow: undefined, userErrors: adminUserErrors(error) };
  }
}
