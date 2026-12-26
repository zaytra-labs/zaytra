import type { ServiceRuntime } from "@zaytra/service-framework";
import { z } from "zod";
import { settings, namespace, type Config } from "./domain.js";
import { brokerPlatform, type Call, type Platform } from "./platform.js";
import type { Provider } from "./providers/contract.js";
import { providerDefinition } from "./providers/index.js";

export interface Billing {
  config: Config;
  scope: string;
  provider: Provider;
  platform: Platform | null;
  // Units billed for a per-seat price. The product owns the definition of a paid seat.
  quantity(organizationId: string): Promise<number>;
}
const units = z.object({ quantity: z.int().min(1).max(1_000_000) });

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
  return {
    config,
    scope: namespace(config),
    provider: providerDefinition(config.provider).create(config, required),
    platform: config.platform === "broker" ? brokerPlatform(call) : null,
    async quantity(organizationId) {
      if (!config.quantityAction) {
        throw Error("Missing quantityAction");
      }
      return units.parse(await call(config.quantityAction, { organizationId })).quantity;
    },
  };
}

export function billing(runtime: ServiceRuntime): Billing {
  if (!runtime.services.billing) {
    throw Error("Billing payments are disabled");
  }
  return runtime.services.billing;
}
