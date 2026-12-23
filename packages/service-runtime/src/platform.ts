/**
 * Platform-only API: subscriptions to types registered at startup and publication of internal
 * events. Platform services import it from `@zaytra/service-runtime/platform`; the public framework
 * exports never include this entry.
 */
export {
  PlatformBatchEventHandler,
  PlatformEventHandler,
  contributions,
} from "./decorators/EventHandler.js";
export { emitPlatformEvent } from "./broker/emitEvent.js";
export { dispatchIntegrationMutation } from "./broker/dispatchIntegrationMutation.js";
