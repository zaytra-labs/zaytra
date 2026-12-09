import type { Environment } from "./model.js";

/**
 * Naming conventions that the generated artifacts rely on.
 *
 * Traefik addresses services by Swarm VIP DNS, Alloy by `tasks.<stack>_<service>`, observability
 * placement by node label. Therefore the names of stacks, networks and labels are part of the bundle
 * contract and are published in `requirements.json`.
 */
export function stackNames(env: Environment) {
  return {
    application: `zaytra-${env.name}-app`,
    platform: `zaytra-${env.name}-platform`,
    migration: `zaytra-${env.name}-migration`,
  };
}

/**
 * Overlay network subnets. `edge` is also the trusted proxy CIDR for IAM: Traefik
 * reaches the runtime through it, and the launcher looks for the gateway callback address in `internal`.
 */
export const networkSubnets = { internal: "10.80.0.0/16", edge: "10.81.0.0/16" } as const;

export function networkNames(env: Pick<Environment, "name">) {
  return {
    internal: `zaytra-${env.name}-internal`,
    edge: `zaytra-${env.name}-edge`,
  };
}

/**
 * Executor environment variable with the Cloudflare Tunnel connector token. The tunnel is created by the operator,
 * the token does not end up in the environment profile.
 */
export const tunnelTokenVariable = "CLOUDFLARE_TUNNEL_TOKEN";

/** Node label by which global observability services are scheduled. */
export const environmentLabel = "zaytra.environment";

/** Directory where Swarm mounts secrets: the launcher reads them by variable name. */
export const secretMountDirectory = "/run/secrets";

const slug = (value: string) => value.toLowerCase().replaceAll("_", "-");

/** The Docker secret name allows targeted rotation of a binding without replacing the other secrets. */
export function secretName(env: Environment, key: string, version = env.secretsVersion): string {
  return `zaytra-${env.name}-${slug(key)}-${version}`;
}

/** The Docker config name is content-addressed: a file change yields a new config and a rolling update. */
export function configName(env: Environment, source: string, digest: string): string {
  return `zaytra-${env.name}-${slug(source)}-${digest.slice(0, 12)}`;
}
