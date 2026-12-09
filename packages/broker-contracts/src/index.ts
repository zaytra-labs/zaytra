/**
 * @zaytra/broker-contracts
 *
 * Shared TypeScript types for broker actions and events.
 *
 * Usage:
 * ```typescript
 * import type { Apps, Media, IAM } from "@zaytra/broker-contracts";
 *
 * const result = await broker.call<
 *   Apps.ExecuteCapabilityResult,
 *   Apps.ExecuteCapabilityParams
 * >(
 *   "apps.executeCapability",
 *   { projectId, capability: "notifications", operation: "sendEmail", input }
 * );
 * ```
 */

export * from "./shared.js";
export * from "./actions/index.js";
export * from "./events/index.js";
