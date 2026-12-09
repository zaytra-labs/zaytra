import { Inject, Injectable } from "@nestjs/common";
import type {
  DomainEvent,
  EventHandlerDelivery,
  EventHandlerResponse,
} from "@zaytra/event-contracts";
import {
  EventHandlers,
  InjectBroker,
  ServiceBroker,
  type BrokerCallContext,
} from "@zaytra/service-runtime";
import { PlatformEventHandler } from "@zaytra/service-runtime/platform";
import { listNotificationTriggerEventTypes } from "../infrastructure/templates/TemplateDefinitionRegistry.js";
import { Kernel } from "../kernel/Kernel.js";
import { NotificationIngressService } from "./NotificationIngressService.js";

interface NotificationEventHandlerParams {
  event: DomainEvent<string, Record<string, unknown>>;
  delivery: EventHandlerDelivery;
}

/** Trigger types of the definitions contributed by the configured services. */
export const NOTIFICATION_SUBSCRIBED_EVENT_TYPES: readonly string[] =
  listNotificationTriggerEventTypes();

@Injectable()
export class NotificationEventHandlers extends EventHandlers {
  constructor(
    @InjectBroker("notifications") broker: ServiceBroker,
    @Inject(NotificationIngressService)
    private readonly ingress: NotificationIngressService,
  ) {
    super(broker);
  }

  /** Without event-triggered definitions Notifications subscribes to nothing. */
  override onModuleInit(): void {
    if (NOTIFICATION_SUBSCRIBED_EVENT_TYPES.length > 0) {
      super.onModuleInit();
    }
  }

  @PlatformEventHandler(NOTIFICATION_SUBSCRIBED_EVENT_TYPES, { retry: { maxAttempts: 5 } })
  async handleEvent(
    params: NotificationEventHandlerParams,
    context: BrokerCallContext,
  ): Promise<EventHandlerResponse<unknown>> {
    if (Kernel.getInstance().definitions.forEvent(params.event.eventType).length === 0) {
      return { success: true };
    }
    return this.ingress.enqueue(params, context);
  }
}
