import { buildAdminContextMiddleware as buildMiddleware } from "@zaytra/request-context";
import type { ServiceBroker } from "@zaytra/service-runtime";

export function buildAdminContextMiddleware(broker: ServiceBroker) {
  return buildMiddleware(broker, {
    serviceName: "APPS",
    requireProject: false,
  });
}
