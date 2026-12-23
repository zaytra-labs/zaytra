import { loadNotificationProject } from "../../infrastructure/templates/loadNotificationProject.js";
import { BaseScript } from "../../kernel/BaseScript.js";
import { adminUserErrors, type AdminUserError } from "../shared/adminScriptSupport.js";
import type { NotificationPreviewParams, NotificationPreviewView } from "./dto/index.js";
import { RequireNotificationsAccess } from "../shared/notificationsAccess.js";

export interface NotificationPreviewResult {
  preview?: NotificationPreviewView;
  userErrors: AdminUserError[];
}

/** Renders the definition's sample data with the project's real `project` envelope. */
export class NotificationPreviewScript extends BaseScript<
  NotificationPreviewParams,
  NotificationPreviewResult
> {
  @RequireNotificationsAccess("read")
  protected async execute(params: NotificationPreviewParams) {
    const project = await loadNotificationProject(
      this.services.broker,
      this.context.project.id,
      this.context.project.organizationId,
    );
    return {
      preview: await this.renderer.preview({ ...params, project }),
      userErrors: [],
    };
  }

  protected handleError(error: unknown): NotificationPreviewResult {
    return { preview: undefined, userErrors: adminUserErrors(error) };
  }
}
