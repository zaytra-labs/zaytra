import type { ProviderDefinition } from "./contract.js";
import { paddle } from "./paddle.js";
import { stripe } from "./stripe.js";

/** Every payment provider. The key is the `provider` of the configuration and of the webhook path. */
export const providers: Readonly<Record<string, ProviderDefinition>> = { stripe, paddle };

/** Variables of all providers. Only the configured one needs values. */
export const providerEnv = Object.fromEntries(
  Object.values(providers).flatMap(({ env }) => Object.entries(env)),
);

export function providerDefinition(name: string): ProviderDefinition {
  const definition = Object.hasOwn(providers, name) ? providers[name] : undefined;
  if (!definition) {
    throw Error("Unknown payment provider " + name);
  }
  return definition;
}
