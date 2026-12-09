import { loadAdminRuntimeConfig } from "../runtime-config/server";

/** The shell server's Sentry is configured by the same `observability.sentry` from zaytra.yml as the browser. */
export function serverSentryConfig() {
  const config = loadAdminRuntimeConfig();
  return { sentry: config.sentry, graphqlEndpoint: config.graphql.endpoint };
}
