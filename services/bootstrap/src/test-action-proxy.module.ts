import { Module } from "@nestjs/common";
import { BrokerModule } from "@zaytra/service-runtime";
import { TestActionProxyService } from "./test-action-proxy.service.js";

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "test" })],
  providers: [TestActionProxyService],
})
export class TestActionProxyModule {}
