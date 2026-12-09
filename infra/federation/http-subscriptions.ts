import type { HTTPCallbackTransportOptions } from "@graphql-hive/gateway";

const DEFAULT_HEARTBEAT_INTERVAL_MS = 5_000;

export interface HttpSubscriptionGatewayConfig {
  readonly webhooks: true;
  readonly transportEntries: {
    readonly "*.http": {
      readonly options: {
        readonly subscriptions: {
          readonly kind: "http-callback";
          readonly options: HTTPCallbackTransportOptions;
        };
      };
    };
  };
}

export function createHttpSubscriptionGatewayConfig(
  publicUrl: string,
): HttpSubscriptionGatewayConfig {
  const callbackUrl = new URL(publicUrl);
  // Pod IP addresses the gateway holding this subscription; clients reconnect
  // through the public gateway Service after that pod is lost.
  if (process.env.ZAYTRA_GATEWAY_CALLBACK_HOST)
    callbackUrl.hostname = process.env.ZAYTRA_GATEWAY_CALLBACK_HOST;
  if (callbackUrl.search || callbackUrl.hash) {
    throw new Error("Subscription callback URL must not contain a query or fragment");
  }

  const callbackPath = callbackUrl.pathname.replace(/\/+$/, "");
  if (!callbackPath) {
    throw new Error("Subscription callback URL must include a non-root path");
  }
  const normalizedPublicUrl = `${callbackUrl.origin}${callbackPath}`;

  return {
    webhooks: true,
    transportEntries: {
      "*.http": {
        options: {
          subscriptions: {
            kind: "http-callback",
            options: {
              // The transport appends the subscription ID directly to public_url,
              // while path identifies the local webhook route. Both values must
              // therefore contain the callback path.
              public_url: normalizedPublicUrl,
              path: callbackPath,
              heartbeat_interval: DEFAULT_HEARTBEAT_INTERVAL_MS,
            },
          },
        },
      },
    },
  };
}
