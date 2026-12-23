import { initializeAdminSentry } from "./observability/sentry";
import { getAdminRuntimeConfig } from "./runtime-config/client";
import { ADMIN_RUNTIME_CONFIG_ELEMENT_ID } from "./runtime-config/types";

function initialize() {
  if (!document.getElementById(ADMIN_RUNTIME_CONFIG_ELEMENT_ID)) {
    return;
  }
  const config = getAdminRuntimeConfig();
  void initializeAdminSentry(config.sentry, "browser", config.graphql.endpoint);
}

// The root layout puts the configuration in <head>, but React hoists Next's async scripts above it:
// if the script runs before the parser reaches the element, wait for the document to be parsed.
if (document.getElementById(ADMIN_RUNTIME_CONFIG_ELEMENT_ID)) {
  initialize();
} else {
  document.addEventListener("DOMContentLoaded", initialize, { once: true });
}
export { onRouterTransitionStart } from "./observability/sentry";
