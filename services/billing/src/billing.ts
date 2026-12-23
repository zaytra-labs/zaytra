import type { ServiceRuntime } from "@zaytra/service-framework";
import { settings, namespace, type Config } from "./domain.js";
import { brokerPlatform, type Call, type Platform } from "./platform.js";
import type { Provider } from "./providers/contract.js";
import { stripeProvider } from "./providers/stripe.js";
import { paddleProvider } from "./providers/paddle.js";

export interface Billing {
  config: Config;
  scope: string;
  provider: Provider;
  platform: Platform | null;
}
export function createBilling(
  input: unknown,
  env: Readonly<Record<string, string | undefined>>,
  call: Call,
): Billing {
  const config = settings.parse(input);
  const required = (name: string) => {
    const value = env[name];
    if (!value) {
      throw Error("Missing " + name);
    }
    return value;
  };
  const apiKey = required("BILLING_API_KEY");
  const secret = required("BILLING_WEBHOOK_SECRET");
  const provider =
    config.provider === "stripe"
      ? stripeProvider(config, apiKey, secret)
      : paddleProvider(config, apiKey, secret, required("BILLING_PADDLE_CLIENT_TOKEN"));
  return {
    config,
    scope: namespace(config),
    provider,
    platform: config.platform === "broker" ? brokerPlatform(call) : null,
  };
}

export function billing(runtime: ServiceRuntime): Billing {
  if (!runtime.services.billing) {
    throw Error("Billing payments are disabled");
  }
  return runtime.services.billing;
}
