import { PlatformActions } from "./handlers/PlatformActions.js";
import { Module } from "@nestjs/common";
import { BrokerModule } from "@zaytra/service-runtime";
import { AuditNestService } from "./audit.nest-service.js";
import { AuditEventHandlers } from "./handlers/index.js";

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "audit" })],
  providers: [AuditNestService, AuditEventHandlers, PlatformActions],
})
export class AuditModule {}
