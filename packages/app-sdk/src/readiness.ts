import { createHash } from "node:crypto";
import { z } from "zod";
import type { AppHostContext, AppManifest } from "./index.js";

/**
 * null denotes the readiness of the installation as a whole, a string denotes a declared
 * capability.
 */
export const AppCapabilityReadinessSchema = z
  .object({
    capability: z.string().min(1).nullable(),
    status: z.enum(["NOT_CONFIGURED", "CHECKING", "READY", "INVALID", "UNAVAILABLE"]),
    reasonCode: z.string().min(1).nullable(),
    mode: z.string().min(1).nullable(),
    configurationRevision: z.string().min(1),
    checkedAt: z.string().datetime().nullable(),
  })
  .strict();
export type AppCapabilityReadiness = z.infer<typeof AppCapabilityReadinessSchema>;
export type AppReadinessFacts = Omit<AppCapabilityReadiness, "capability">;

export function readyAppConfiguration(configurationRevision: string): AppReadinessFacts {
  return { status: "READY", reasonCode: null, mode: null, configurationRevision, checkedAt: null };
}

export function aggregateAppReadiness(
  items: readonly AppCapabilityReadiness[],
): AppCapabilityReadiness {
  if (!items.length) {
    throw new Error("APP_READINESS_EMPTY");
  }
  const priority = { INVALID: 0, NOT_CONFIGURED: 1, UNAVAILABLE: 2, CHECKING: 3, READY: 4 };
  const first = [...items].sort((a, b) => priority[a.status] - priority[b.status])[0]!;
  return {
    ...first,
    capability: null,
    mode: items.every((item) => item.mode === first.mode) ? first.mode : null,
    configurationRevision: createHash("sha256")
      .update(JSON.stringify(items.map((item) => [item.capability, item.configurationRevision])))
      .digest("hex"),
    checkedAt: items.every((item) => item.checkedAt !== null)
      ? items.map((item) => item.checkedAt!).sort()[0]!
      : null,
  };
}

/** The read does not check the external provider. Re-checking is a separate authorized command. */
export function registerAppReadiness(
  host: AppHostContext,
  manifest: AppManifest,
  read: (capability: string | null) => AppReadinessFacts | Promise<AppReadinessFacts>,
  check?: () => Promise<unknown>,
): void {
  const capabilities = manifest.capabilities.map((item) => item.key);
  const parse = (raw: unknown) => {
    const { capability } = z
      .object({ capability: z.string().min(1).nullable() })
      .strict()
      .parse(raw);
    if (capability !== null && !capabilities.includes(capability)) {
      throw new Error("APP_CAPABILITY_NOT_DECLARED");
    }
    return capability;
  };
  const readOne = async (capability: string | null) =>
    AppCapabilityReadinessSchema.parse({ ...(await read(capability)), capability });
  const snapshot = async (capability: string | null) =>
    capability === null && capabilities.length
      ? aggregateAppReadiness(await Promise.all(capabilities.map(readOne)))
      : readOne(capability);
  host.broker.register(manifest.lifecycle.readinessAction, (raw) => snapshot(parse(raw)), {
    readOnly: true,
  });
  host.broker.register(manifest.lifecycle.checkReadinessAction, async (raw) => {
    const capability = parse(raw);
    await host.authorize("project.apps", "write");
    if (check) {
      await check();
    }
    return snapshot(capability);
  });
}
