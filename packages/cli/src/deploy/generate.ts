import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { readFile, readdir, lstat } from "node:fs/promises";
import { resolve, dirname, join, relative } from "node:path";
import { stringify } from "yaml";
import { collectPlaceholders, parseConfigYaml, stringifyConfigYaml } from "@zaytra/service-config";
import { assert, readEnvironment, type Json } from "./model.js";
import { frameworkImageLayout, projectImageLayout, swarm } from "./swarm.js";
import { alloyFiles, isCloud } from "./observability.js";
import { escapeStackInterpolation, materializeStackAssets } from "./assets.js";
import {
  environmentLabel,
  networkNames,
  networkSubnets,
  secretMountDirectory,
  stackNames,
  tunnelTokenVariable,
} from "./names.js";
import { describeRepository, findDeploymentSources } from "./repository.js";
import { releaseDirectory, writeRelease } from "./bundle.js";
import { subgraphName, subgraphSurfaces } from "../federation-names.js";
import { hasAdminSubgraph } from "../unit-conventions.js";
import { getProject } from "../project.js";

export const generatorVersion = "zaytra-deploy/3";

const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";
const sha256 = (content: string) => createHash("sha256").update(content).digest("hex");

/** Subgraph endpoints for the gateway: names must match the names in the supergraph. */
function subgraphEndpoints(config: Json, apps: string[]) {
  const endpoints: Record<string, string> = {};
  for (const [name, svc] of Object.entries(config.services ?? {}) as Array<[string, Json]>)
    for (const surface of subgraphSurfaces) {
      const port =
        svc.ports?.[`${surface}_graphql`] ??
        (surface === "admin" ? svc.ports?.iam_http : undefined);
      if (port)
        endpoints[subgraphName({ kind: "service", name }, surface)] =
          `http://zaytra-${name}:${port}/graphql`;
    }
  for (const app of apps)
    for (const surface of subgraphSurfaces) {
      const port = config.services?.apps?.ports?.[`app_${surface}_graphql`];
      if (port)
        endpoints[subgraphName({ kind: "app", name: app }, surface)] =
          `http://zaytra-apps:${port}/subgraphs/${app}/graphql`;
    }
  return endpoints;
}

/** Canonical runtime config of the repository: the local supergraph is composed from exactly this. */
export const canonicalConfigPath = "deploy/runtime/config.yaml";

/**
 * Checks endpoints against the composed supergraph of the working tree.
 *
 * The schema inside the image is not available to the generator, but for the canonical config local composition
 * catches a subgraph name mismatch before the release rather than at gateway startup. For an arbitrary config
 * the working tree's supergraph describes a different set of services, so the check is skipped.
 */
async function verifySupergraphs(
  root: string,
  configPath: string,
  endpoints: Record<string, string>,
): Promise<boolean> {
  if (resolve(configPath) !== join(root, canonicalConfigPath)) return false;
  let verified = false;
  for (const surface of subgraphSurfaces) {
    const path = join(root, `infra/federation/supergraph-${surface}.graphql`);
    if (!existsSync(path)) continue;
    verified = true;
    const schema = await readFile(path, "utf8");
    for (const match of schema.matchAll(/join__graph\(name:\s*"([^"]+)"/g))
      assert(endpoints[match[1]], `supergraph-${surface}: no endpoint for subgraph ${match[1]}`);
  }
  return verified;
}

/** Apps with an Admin subgraph; the App code is the name of its directory. */
async function readSourceApps(root: string) {
  const appsRoot = join(root, "apps");
  if (!existsSync(appsRoot)) return [];
  const apps: string[] = [];
  for (const entry of await readdir(appsRoot, { withFileTypes: true }))
    if (entry.isDirectory() && hasAdminSubgraph(join(appsRoot, entry.name))) apps.push(entry.name);
  return apps;
}

/** On the client side, platform Apps with a subgraph are listed in the `zaytra` package manifest. */
function readPlatformApps() {
  const manifest = JSON.parse(readFileSync(getProject().platformManifest, "utf8")) as {
    apps?: Record<string, { subgraph?: unknown }>;
  };
  return Object.entries(manifest.apps ?? {})
    .filter(([, app]) => app.subgraph)
    .map(([code]) => code);
}

async function readApps(root: string, framework: boolean) {
  const apps = await readSourceApps(root);
  return [...new Set([...(framework ? [] : readPlatformApps()), ...apps])].sort();
}

export async function generateDeployment(options: {
  config: string;
  environment: string;
  overrides?: string;
}) {
  const environmentPath = resolve(options.environment);
  const configPath = resolve(options.config);
  const environmentSource = await readFile(environmentPath, "utf8");
  const configSource = await readFile(configPath, "utf8");
  const env = readEnvironment(parseConfigYaml(environmentSource));
  const config = parseConfigYaml(configSource) as Json;
  const sources = findDeploymentSources(import.meta.dirname, () => getProject().root);
  const { root } = sources;
  const stacks = swarm(env, config, sources.framework ? frameworkImageLayout : projectImageLayout);
  const stackFiles = stackNames(env);
  // The release always lies next to the environment profile: the path is not configurable.
  const out = join(dirname(environmentPath), releaseDirectory);

  const files: Record<string, string> = {};
  const endpoints = subgraphEndpoints(stacks.config, await readApps(root, sources.framework));
  const supergraphVerified =
    sources.framework && (await verifySupergraphs(root, configPath, endpoints));
  files["configs/endpoints.json"] = json(endpoints);
  Object.assign(files, alloyFiles(env, stacks.config));
  if (isCloud(env)) {
    files["runtime/swarm-collector.mjs"] = await readFile(
      join(sources.assets, "runtime/swarm-collector.mjs"),
      "utf8",
    );
    files["observability/RUNBOOK.md"] = await readFile(
      join(sources.assets, "OBSERVABILITY.md"),
      "utf8",
    );
  }
  files["configs/zaytra.yml"] = stringifyConfigYaml(stacks.config);
  files["configs/routes.yml"] = stringify(stacks.routes);
  // Launcher runtime contract: which variables to read from mounted secrets.
  files["configs/bindings.json"] = json(
    Object.fromEntries(
      Object.entries(env.secrets).map(([key, binding]) => [key, binding.consumers]),
    ),
  );
  files["runtime/launch.cjs"] = await readFile(join(sources.assets, "runtime/launch.cjs"), "utf8");

  const available = new Set([
    ...Object.keys(env.env),
    ...Object.keys(env.secrets),
    "ZAYTRA_ENVIRONMENT",
    "ZAYTRA_RUNTIME",
    "ZAYTRA_INSTANCE",
    "TUNNEL_POD_CIDR",
  ]);
  const requiredVariables = collectPlaceholders(stacks.config).sort();
  for (const key of requiredVariables)
    assert(available.has(key), `zaytra.yml: no env or secret binding for ${key}`);
  // Config is shared by every Node process; each receives the bindings needed to parse it.
  // Standalone Admin serves a prebuilt artifact and does not parse the shared backend config.
  const allConsumers = [
    ...Object.keys(stacks.app.services).filter((service) => service !== "admin"),
    "migration",
  ];
  for (const key of requiredVariables) {
    if (env.secrets[key])
      for (const consumer of allConsumers)
        assert(
          env.secrets[key].consumers.includes(consumer),
          `Shared zaytra.yml uses ${key}: add consumer ${consumer}`,
        );
  }

  // Stack files are completed with configs/secrets declarations and only then serialized.
  const assets = materializeStackAssets(env, stacks, files);
  files["swarm/application.generated.json"] = json(escapeStackInterpolation(stacks.app));
  files["swarm/platform.generated.json"] = json(escapeStackInterpolation(stacks.platform));
  files["swarm/migration.generated.json"] = json(escapeStackInterpolation(stacks.migration));
  files["bindings/configs.required.json"] = json({ stacks: stackFiles, configs: assets.configs });
  files["bindings/secrets.required.json"] = json({
    mountDirectory: secretMountDirectory,
    secretsVersion: env.secretsVersion,
    secrets: assets.secrets,
  });

  if (options.overrides) {
    const source = resolve(options.overrides);
    assert(existsSync(source), "The overrides directory does not exist");
    const copy = async (dir: string) => {
      for (const item of await readdir(dir, { withFileTypes: true })) {
        const path = join(dir, item.name),
          rel = relative(source, path).replaceAll("\\", "/");
        assert(
          !(await lstat(path)).isSymbolicLink(),
          `Symlinks are not allowed in an override: ${rel}`,
        );
        if (item.isDirectory()) {
          await copy(path);
          continue;
        }
        assert(
          /^swarm\/(application|platform|migration)\.override\.ya?ml$/.test(rel),
          `Unsupported override ${rel}`,
        );
        assert(!files[rel], `An override cannot replace the generated file ${rel}`);
        files[rel] = await readFile(path, "utf8");
      }
    };
    await copy(source);
  }

  const requiredEnvironment: string[] = [tunnelTokenVariable];
  for (const binding of Object.values(env.secrets))
    if (binding.source === "env") requiredEnvironment.push(binding.key);
  if (Object.values(env.secrets).some((s) => s.source === "infisical"))
    requiredEnvironment.push("INFISICAL_TOKEN");
  files["requirements.json"] = json({
    tools: ["docker CLI"],
    environment: [...new Set(requiredEnvironment)],
    // Names that Traefik, Alloy and placement rely on: the executor must respect them.
    stacks: {
      names: stackFiles,
      files: {
        [stackFiles.application]: "swarm/application.generated.json",
        [stackFiles.platform]: "swarm/platform.generated.json",
        [stackFiles.migration]: "swarm/migration.generated.json",
      },
      order: ["platform", "stop application", "migration", "application"],
    },
    // Bootstrap order before the first stack deploy: without networks and the tunnel secret, platform does not start.
    bootstrap: [
      "swarm init/join over private node addresses",
      `node labels from nodeLabels${env.cluster.runtimeNodes ? " and runtimeNodes" : ""}`,
      "overlay networks from networks",
      `tunnel secret from ${tunnelTokenVariable}`,
      "secrets from bindings/secrets.required.json",
    ],
    networks: [
      {
        name: networkNames(env).internal,
        driver: "overlay",
        encrypted: true,
        subnet: networkSubnets.internal,
      },
      {
        name: networkNames(env).edge,
        driver: "overlay",
        encrypted: true,
        subnet: networkSubnets.edge,
      },
    ],
    nodeLabels: { [environmentLabel]: env.name },
    ...(env.cluster.runtimeNodes
      ? {
          runtimeNodes: Object.fromEntries(
            env.cluster.runtimeNodes.map((runtime) => [
              `zaytra-${env.name}-${runtime}`,
              { runtime, labels: { [environmentLabel]: env.name, "zaytra.runtime": runtime } },
            ]),
          ),
        }
      : {}),
    secrets: { mountDirectory: secretMountDirectory, contract: "bindings/secrets.required.json" },
    configs: { contract: "bindings/configs.required.json" },
    prerequisites: [
      "Images are already published and contain the production IAM provider and the built federation schema",
      "Servers with Docker are prepared, Docker Swarm is initialized, nodes are connected by a private network",
      "The executor's Docker CLI is connected to a manager node; registry credentials are available",
      "PostgreSQL (business and DBOS), S3 and other external dependencies are configured",
      `Cloudflare Tunnel is created; its public hostnames from routes point to http://traefik:8080`,
      `Every node of the environment has the label ${environmentLabel}=${env.name}`,
      "Secret values are created as Docker secrets with names from bindings/secrets.required.json",
      ...(isCloud(env)
        ? [
            "A Grafana Cloud stack with Metrics and Logs is created; dashboards and alerts are configured outside the bundle",
            "A Sentry Cloud project is already created; the DSN arrives via a secret binding",
            "Docker uses the standard data-root /var/lib/docker; Alloy reads JSON logs from the nodes",
          ]
        : []),
    ],
  });
  files["README.md"] =
    `# Deployment artifacts: ${env.name}\n\nGenerated without calling cloud APIs. Images are not built, workloads are not applied.\n\nThe bundle targets a ready Docker Swarm cluster and contains stack files, configuration artifacts and configs/secrets contracts. The deploy executor and the CI workflow are intentionally not part of the bundle.\n\nStack files are applicable without transformation: every config is declared as a bundle file with a content-addressed name, every secret as an external declaration with a name from bindings/secrets.required.json.\n\nThe external deployment system is responsible for preparing servers and Swarm, creating networks and secrets, running the migration stack, applying the platform/application stacks and checking readiness. The requirements are listed in requirements.json.\n`;

  const hashes = Object.fromEntries(
    Object.entries(files)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, content]) => [name, sha256(content)]),
  );
  const manifest = {
    version: 2,
    generator: generatorVersion,
    repository: describeRepository(root),
    inputs: {
      config: { path: relative(root, configPath), sha256: sha256(configSource) },
      environment: { path: relative(root, environmentPath), sha256: sha256(environmentSource) },
      supergraphVerified,
    },
    environment: env,
    stacks: stackFiles,
    files: hashes,
  };
  files["manifest.json"] = json(manifest);

  return await writeRelease(out, files);
}
