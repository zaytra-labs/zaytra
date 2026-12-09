import { initializeAdminSentry } from "./src/observability/sentry";
import { serverSentryConfig } from "./src/observability/server-config";
export function registerSentry() {
  const { sentry, graphqlEndpoint } = serverSentryConfig();
  return initializeAdminSentry(sentry, "node", graphqlEndpoint);
}
