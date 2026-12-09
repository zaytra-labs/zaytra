import type { ApolloServerPlugin, BaseContext } from "@apollo/server";
import {
  ApolloServerPluginSubscriptionCallback,
  type ApolloServerPluginSubscriptionCallbackOptions,
} from "@apollo/server/plugin/subscriptionCallback";

export type HttpCallbackSubscriptionPluginOptions = ApolloServerPluginSubscriptionCallbackOptions;

const HEARTBEAT_SAFETY_FACTOR = 0.5;

function addHeartbeatSafetyMargin(subscriptionExtension: unknown): void {
  if (!subscriptionExtension || typeof subscriptionExtension !== "object") {
    return;
  }

  const extension = subscriptionExtension as Record<string, unknown>;
  const interval = extension.heartbeatIntervalMs ?? extension.heartbeat_interval_ms;
  if (typeof interval !== "number" || !Number.isFinite(interval) || interval <= 1) {
    return;
  }

  const safeInterval = Math.max(1, Math.floor(interval * HEARTBEAT_SAFETY_FACTOR));
  if (extension.heartbeatIntervalMs !== undefined) {
    extension.heartbeatIntervalMs = safeInterval;
  } else {
    extension.heartbeat_interval_ms = safeInterval;
  }
}

/**
 * Enables Apollo subgraphs to deliver GraphQL subscription results to Hive Gateway
 * through the HTTP Callback Protocol.
 */
export function createHttpCallbackSubscriptionPlugin<TContext extends BaseContext = BaseContext>(
  options?: HttpCallbackSubscriptionPluginOptions,
): ApolloServerPlugin<TContext> {
  const callbackPlugin = ApolloServerPluginSubscriptionCallback(options);

  return {
    ...callbackPlugin,
    async requestDidStart(requestContext) {
      // Hive uses heartbeatIntervalMs as its inactivity timeout while Apollo
      // schedules heartbeats at that exact interval. Send them sooner so
      // transport and network latency cannot expire an otherwise live stream.
      addHeartbeatSafetyMargin(requestContext.request.extensions?.subscription);
      return callbackPlugin.requestDidStart?.(requestContext);
    },
  } as ApolloServerPlugin<TContext>;
}
