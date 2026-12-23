import { assertProtectedEnqueue } from "./protectedContent.js";
import { Injectable } from "@nestjs/common";
import type { Notifications } from "@zaytra/broker-contracts";
import type { ContextProject } from "@zaytra/request-context";
import {
  Action,
  BrokerActions,
  InjectBroker,
  ServiceBroker,
  type BrokerCallContext,
} from "@zaytra/service-runtime";
import { runWithContext, ServiceContext } from "../context/index.js";
import { toProjectEnvelope } from "../infrastructure/templates/ProjectEnvelope.js";
import { readNotificationProject } from "../infrastructure/templates/loadNotificationProject.js";
import type { NotificationDefinition } from "../infrastructure/templates/TemplateDefinitionRegistry.js";
import { Kernel } from "../kernel/Kernel.js";
import { Loader } from "../loaders/Loader.js";

@Injectable()
export class NotificationBrokerActions extends BrokerActions {
  constructor(@InjectBroker("notifications") broker: ServiceBroker) {
    super(broker);
  }

  private get kernel(): Kernel {
    return Kernel.getInstance();
  }

  /**
   * Enqueues a definition owned by the calling service for explicit recipients. The workflow loads
   * the project identity, checks the data against the definition and attaches `project`.
   */
  @Action("enqueue")
  async enqueue(
    params: Notifications.EnqueueNotificationParams,
    context: BrokerCallContext,
  ): Promise<Notifications.EnqueueNotificationResult> {
    const definition = this.kernel.definitions.get(params.key);
    if (
      context.caller.kind !== "action" ||
      context.app ||
      context.caller.service !== definition.service
    ) {
      throw new Error(`Notification ${params.key} can only be enqueued by ${definition.service}`);
    }
    assertProtectedEnqueue(params);
    await readNotificationProject(
      this.broker,
      params.projectId,
      params.organizationId,
      params.protectedContent ? { activeOnly: true, notificationPurpose: "realmSender" } : {},
    );
    const { channels, ...request } = params;
    const started = await this.broker.startWorkflow(
      params.protectedContent ? "notifications.enqueueAuth" : "notifications.enqueue",
      {
        ...request,
        subject: params.subject ?? {
          type: "notification",
          id: params.idempotencyKey,
        },
        correlationId: params.correlationId ?? params.idempotencyKey,
        sourceService: context.caller.service,
        purpose: "BUSINESS",
        forcedChannels: channels,
      },
      {
        source: "content",
        organizationId: params.organizationId,
        resourceId: `${context.caller.service}:${params.idempotencyKey}`,
        operation: `notifications.enqueue:${params.key}`,
        content: params,
      },
      {
        workflowContext: {
          scope: {
            kind: "organization",
            organizationId: params.organizationId,
            projectId: params.projectId,
          },
        },
      },
    );
    return { workflowId: started.workflowId, accepted: true };
  }

  /** Sends the definition's sample data to the entered recipient. */
  @Action("sendTest")
  async sendTest(
    params: Notifications.SendTestNotificationParams,
    context: BrokerCallContext,
  ): Promise<Notifications.EnqueueNotificationResult> {
    this.assertInternalCaller(context);
    this.kernel.definitions.get(params.key);
    await readNotificationProject(this.broker, params.projectId, params.organizationId, {
      activeOnly: true,
    });
    const started = await this.broker.startWorkflow(
      "notifications.enqueue",
      {
        projectId: params.projectId,
        organizationId: params.organizationId,
        key: params.key,
        recipients: [params.recipient],
        locale: params.locale,
        data: null,
        idempotencyKey: params.idempotencyKey,
        subject: { type: "notificationTest", id: params.idempotencyKey },
        correlationId: params.idempotencyKey,
        sourceService: "notifications",
        purpose: "TEST",
        forcedChannels: [params.channel],
      },
      {
        source: "content",
        organizationId: params.organizationId,
        resourceId: params.idempotencyKey,
        operation: "notifications.sendTest",
        content: params,
      },
      {
        workflowContext: {
          scope: {
            kind: "organization",
            organizationId: params.organizationId,
            projectId: params.projectId,
          },
        },
      },
    );
    return { workflowId: started.workflowId, accepted: true };
  }

  @Action("preview")
  async preview(
    params: Notifications.PreviewNotificationParams,
    context: BrokerCallContext,
  ): Promise<Notifications.PreviewNotificationResult> {
    this.assertInternalCaller(context);
    const project = await readNotificationProject(
      this.broker,
      params.projectId,
      params.organizationId,
      { activeOnly: true },
    );
    const envelope = toProjectEnvelope(project);
    return this.withProject(project, () =>
      this.kernel.renderer.preview({ ...params, project: envelope }),
    );
  }

  @Action("getDefinition")
  async getDefinition(
    params: Notifications.GetNotificationDefinitionParams,
    context: BrokerCallContext,
  ): Promise<
    Notifications.NotificationDefinitionMetadata &
      Pick<NotificationDefinition, "title" | "triggers">
  > {
    this.assertInternalCaller(context);
    const project = await readNotificationProject(
      this.broker,
      params.projectId,
      params.organizationId,
    );
    return this.withProject(project, async () => {
      const definition = this.kernel.definitions.get(params.key);
      const setting = await this.kernel.repository.settings.getDefinitionSetting(params.key);
      const channelSettings = await this.kernel.repository.settings.listChannelSettings(params.key);
      return {
        key: definition.key,
        title: definition.title,
        audience: definition.audience,
        optional: definition.optional,
        allowedChannels: definition.allowedChannels,
        defaultChannels: definition.defaultChannels,
        variables: definition.variables,
        triggers: definition.triggers,
        enabled: definition.optional ? (setting?.enabled ?? false) : true,
        activeChannels: definition.allowedChannels.filter(
          (channel) =>
            channelSettings.find((entry) => entry.channel === channel)?.enabled ??
            definition.defaultChannels.includes(channel),
        ),
      };
    });
  }

  @Action("getTemplate")
  async getTemplate(
    params: Notifications.GetNotificationTemplateParams,
    context: BrokerCallContext,
  ) {
    this.assertInternalCaller(context);
    const project = await readNotificationProject(
      this.broker,
      params.projectId,
      params.organizationId,
    );
    return this.withProject(project, async () => {
      const active = await this.kernel.repository.templates.findActive(
        params.key,
        params.channel,
        params.locale,
      );
      return active
        ? {
            source: "REVISION",
            revision: active.revision,
          }
        : { source: "DEFAULT", revision: null };
    });
  }

  @Action("getDelivery")
  async getDelivery(
    params: Notifications.GetNotificationDeliveryParams,
    context: BrokerCallContext,
  ) {
    this.assertInternalCaller(context);
    const project = await readNotificationProject(
      this.broker,
      params.projectId,
      params.organizationId,
    );
    return this.withProject(project, async () => {
      const bundle = await this.kernel.repository.deliveries.getBundle(params.deliveryId);
      if (!bundle) {
        return null;
      }
      return {
        delivery: {
          id: bundle.delivery.id,
          occurrenceId: bundle.delivery.occurrenceId,
          channel: bundle.delivery.channel,
          purpose: bundle.delivery.purpose,
          status: bundle.delivery.status,
          providerCode: bundle.delivery.providerCode,
          providerMessageId: bundle.delivery.providerMessageId,
          locale: bundle.delivery.locale,
          attemptCount: bundle.delivery.attemptCount,
          nextAttemptAt: bundle.delivery.nextAttemptAt,
          lastErrorKind: bundle.delivery.lastErrorKind,
          lastErrorCode: bundle.delivery.lastErrorCode,
          createdAt: bundle.delivery.createdAt,
          updatedAt: bundle.delivery.updatedAt,
        },
        occurrence: {
          id: bundle.occurrence.id,
          definitionKey: bundle.occurrence.definitionKey,
          sourceEventId: bundle.occurrence.sourceEventId,
          sourceEventType: bundle.occurrence.sourceEventType,
          correlationId: bundle.occurrence.correlationId,
          status: bundle.occurrence.status,
          createdAt: bundle.occurrence.createdAt,
        },
        recipient: {
          id: bundle.recipient.id,
          recipientRef: bundle.recipient.recipientRef,
          userId: bundle.recipient.userId,
          locale: bundle.recipient.locale,
          displayName: bundle.recipient.displayName,
        },
      };
    });
  }

  @Action("listDeliveryAttempts")
  async listDeliveryAttempts(
    params: Notifications.ListNotificationDeliveryAttemptsParams,
    context: BrokerCallContext,
  ) {
    this.assertInternalCaller(context);
    const project = await readNotificationProject(
      this.broker,
      params.projectId,
      params.organizationId,
    );
    return this.withProject(project, () =>
      this.kernel.repository.deliveries.listAttempts(params.deliveryId),
    );
  }

  private assertInternalCaller(context: BrokerCallContext): void {
    if (context.caller.kind !== "action" || context.caller.service !== "notifications") {
      throw new Error("Notification administration action is internal");
    }
  }

  private withProject<T>(project: ContextProject, operation: () => Promise<T>): Promise<T> {
    return runWithContext(
      new ServiceContext({
        requestId: `notification-broker-${Date.now()}`,
        kernel: this.kernel,
        loaders: new Loader(this.kernel.repository, this.kernel.renderer),
        project,
      }),
      operation,
    );
  }
}
