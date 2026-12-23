import { createHash } from "node:crypto";
import { assert, type Environment, type Json } from "./model.js";
import {
  configName,
  secretMountDirectory,
  secretName,
  stackNames,
  tunnelTokenVariable,
} from "./names.js";

/** Bundle file from which a Docker config is created for each stack source. */
const configSourceFiles: Record<string, string> = {
  zaytra: "configs/zaytra.yml",
  launcher: "runtime/launch.cjs",
  bindings: "configs/bindings.json",
  endpoints: "configs/endpoints.json",
  routes: "configs/routes.yml",
  "alloy-metrics": "configs/alloy-metrics.alloy",
  "alloy-logs": "configs/alloy-logs.alloy",
  "swarm-collector": "runtime/swarm-collector.mjs",
};

export interface ConfigRequirement {
  source: string;
  name: string;
  file: string;
  sha256: string;
  mounts: Array<{ stack: string; service: string; target: string }>;
}

export interface SecretRequirement {
  key: string;
  name: string;
  source: "env" | "infisical";
  storageKey: string;
  mountPath: string;
  stacks: string[];
  consumers: string[];
}

export interface StackAssets {
  configs: ConfigRequirement[];
  secrets: SecretRequirement[];
}

/**
 * Completes stack files into applicable Compose documents.
 *
 * The generator does not read secret values, but must declare every config and secret that
 * a service references: without top-level declarations `docker stack deploy` rejects the whole stack.
 * Configs are content-addressed, so a change to a bundle file by itself triggers a rolling update.
 */
export function materializeStackAssets(
  env: Environment,
  stacks: { app: Json; platform: Json; migration: Json },
  files: Record<string, string>,
): StackAssets {
  const names = stackNames(env);
  const configs = new Map<string, ConfigRequirement>();
  const secrets = new Map<string, SecretRequirement>();
  const entries: Array<[string, Json]> = [
    [names.application, stacks.app],
    [names.platform, stacks.platform],
    [names.migration, stacks.migration],
  ];

  for (const [stack, document] of entries) {
    for (const [service, definition] of Object.entries(document.services) as Array<
      [string, Json]
    >) {
      for (const mount of (definition.configs ?? []) as Array<{ source: string; target: string }>) {
        const file = configSourceFiles[mount.source];
        assert(file, `Unknown config source ${mount.source}`);
        assert(files[file], `Bundle does not contain ${file} for config ${mount.source}`);
        const requirement =
          configs.get(mount.source) ??
          (() => {
            const sha256 = createHash("sha256").update(files[file]).digest("hex");
            const created: ConfigRequirement = {
              source: mount.source,
              name: configName(env, mount.source, sha256),
              file,
              sha256,
              mounts: [],
            };
            configs.set(mount.source, created);
            return created;
          })();
        requirement.mounts.push({ stack, service, target: mount.target });
        document.configs[mount.source] = {
          // Path relative to the stack file in the swarm/ directory.
          file: `../${file}`,
          name: requirement.name,
        };
      }

      const attached = Object.entries(env.secrets)
        .filter(([, binding]) => binding.consumers.includes(service))
        .map(([key]) => key)
        .sort();
      const mounted = new Set(
        ((definition.secrets ?? []) as Array<{ source: string }>).map((item) => item.source),
      );
      definition.secrets = [
        ...((definition.secrets ?? []) as Array<{ source: string; target: string }>),
        ...attached.filter((key) => !mounted.has(key)).map((key) => ({ source: key, target: key })),
      ];
      if (definition.secrets.length === 0) {
        delete definition.secrets;
      }
      for (const key of attached) {
        const binding = env.secrets[key];
        const requirement =
          secrets.get(key) ??
          (() => {
            const created: SecretRequirement = {
              key,
              name: secretName(env, key, binding.version),
              source: binding.source,
              storageKey: binding.key,
              mountPath: `${secretMountDirectory}/${key}`,
              stacks: [],
              consumers: [],
            };
            secrets.set(key, created);
            return created;
          })();
        if (!requirement.stacks.includes(stack)) {
          requirement.stacks.push(stack);
        }
        if (!requirement.consumers.includes(service)) {
          requirement.consumers.push(service);
        }
        document.secrets[key] = { external: true, name: requirement.name };
      }

      // The connector token belongs to the platform and never ends up in the environment profile:
      // the orchestrator creates the secret from the executor's environment variable.
      for (const mount of (definition.secrets ?? []) as Array<{ source: string; target: string }>) {
        if (env.secrets[mount.source]) {
          continue;
        }
        assert(mount.source === "tunnel", `Unknown secret source ${mount.source}`);
        const requirement =
          secrets.get(mount.source) ??
          (() => {
            const created: SecretRequirement = {
              key: mount.source,
              name: secretName(env, mount.source),
              source: "env",
              storageKey: tunnelTokenVariable,
              mountPath: `${secretMountDirectory}/${mount.target}`,
              stacks: [],
              consumers: [],
            };
            secrets.set(mount.source, created);
            return created;
          })();
        if (!requirement.stacks.includes(stack)) {
          requirement.stacks.push(stack);
        }
        if (!requirement.consumers.includes(service)) {
          requirement.consumers.push(service);
        }
        document.secrets[mount.source] = { external: true, name: requirement.name };
      }
    }
  }

  const sorted = <T extends { name: string }>(items: T[]) =>
    [...items].sort((a, b) => a.name.localeCompare(b.name));
  return { configs: sorted([...configs.values()]), secrets: sorted([...secrets.values()]) };
}

/**
 * Escapes literal `$` in a stack file.
 *
 * `docker stack deploy` substitutes `${VAR}`/`$VAR` from the executor's environment. The bundle
 * is self-contained and does not use such substitutions, so healthcheck shell variables and
 * regex anchors of arguments must reach the container verbatim.
 */
export function escapeStackInterpolation<T>(document: T): T {
  const visit = (node: unknown): unknown => {
    if (typeof node === "string") {
      return node.replaceAll("$", "$$$$");
    }
    if (Array.isArray(node)) {
      return node.map(visit);
    }
    if (node && typeof node === "object") {
      return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, visit(value)]));
    }
    return node;
  };
  return visit(document) as T;
}
