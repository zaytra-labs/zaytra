import { loadWorkerProviders } from "./worker-providers.js";
import { Module } from "@nestjs/common";
import { BrokerModule } from "@zaytra/service-runtime";
import { NotificationBrokerActions } from "./actions/index.js";
import { eventHandlers, NotificationIngressService } from "./handlers/index.js";
import { NotificationsNestService } from "./notifications.nest-service.js";
import { NotificationScheduler } from "./schedulers/NotificationScheduler.js";

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "notifications" })],
  providers: [
    ...(await loadWorkerProviders()),
    NotificationsNestService,
    NotificationBrokerActions,
    NotificationIngressService,
    NotificationScheduler,
    ...eventHandlers,
  ],
})
export class NotificationsModule {}
