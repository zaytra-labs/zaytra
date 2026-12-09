import { metrics } from "@opentelemetry/api";
const meter = metrics.getMeter("zaytra-apps-http");
export const httpFailures = meter.createCounter("zaytra.apps.http.failures", {
  description: "Public ingress errors without URL, body and credential labels.",
});
export const endpointRepairAlerts = meter.createCounter("zaytra.apps.endpoint.repair.alerts", {
  description: "Endpoint registration did not recover within 15 minutes.",
});
export const receiverLeaseExpiring = meter.createCounter("zaytra.apps.receiver.lease_expiring", {
  description: "Retiring receiver token stops being accepted within a day; labels: appCode only.",
});
export const eventLoopLag = meter.createHistogram("zaytra.apps.http.event_loop_lag", {
  unit: "ms",
});
