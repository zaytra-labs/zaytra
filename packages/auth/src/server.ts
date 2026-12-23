/**
 * Server side of `@zaytra/auth`, the equivalent of `@clerk/backend`: a framework-agnostic route
 * handler that talks to the IAM headless API with the confidential web client of one realm, and
 * access token verification for your own API.
 */
export { createZaytraAuth, type ZaytraAuth, type ZaytraAuthHandler } from "./server/handler.js";
export { toNodeHandler } from "./server/node.js";
export {
  forwardedClientIp,
  type ZaytraAuthOptions,
  type ZaytraAuthPages,
} from "./server/config.js";
export * from "./core/protocol.js";
