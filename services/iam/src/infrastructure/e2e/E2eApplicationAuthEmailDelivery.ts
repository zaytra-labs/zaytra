import type {
  ApplicationAuthEmailDeliveryPort,
  ApplicationAuthEmailDeliveryRequest,
  ApplicationAuthEmailDeliveryResult,
} from "../../services/ApplicationAuthEmailDeliveryPort.js";
import type { Repository } from "../../repositories/Repository.js";
import { resolveNotificationsSender } from "../notifications/NotificationsSender.js";

/**
 * Captures email of applications without a Notifications sender. Realms that send through a
 * project exercise the real notification delivery path in E2E tests.
 */
export class E2eApplicationAuthEmailDelivery implements ApplicationAuthEmailDeliveryPort {
  private readonly deliveries: ApplicationAuthEmailDeliveryRequest[] = [];

  constructor(
    private readonly repository: Repository,
    private readonly notificationsDelivery: ApplicationAuthEmailDeliveryPort,
  ) {}

  async enqueue(
    request: ApplicationAuthEmailDeliveryRequest,
  ): Promise<ApplicationAuthEmailDeliveryResult> {
    if (await resolveNotificationsSender(this.repository, request.applicationId)) {
      return this.notificationsDelivery.enqueue(request);
    }
    this.deliveries.push(structuredClone(request));
    return { accepted: true, messageId: request.idempotencyKey };
  }

  list(applicationId: string): ApplicationAuthEmailDeliveryRequest[] {
    return this.deliveries
      .filter((delivery) => delivery.applicationId === applicationId)
      .map((delivery) => structuredClone(delivery));
  }
}
