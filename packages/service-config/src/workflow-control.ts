import { createHmac } from "node:crypto";
import type { Config } from "./schema.js";
import { resolveServiceRuntime } from "./runtime.js";

/**
 * The secret that signs workflow admission. The loader leaves the placeholder of an unbound variable
 * in the configuration, and a placeholder can be long enough to look like a secret.
 */
export function resolveWorkflowAdmissionSecret(
  workflows: NonNullable<Config["workflows"]>,
  environment: NodeJS.ProcessEnv = process.env,
): string {
  const secret = environment.ZAYTRA_WORKFLOW_ADMISSION_SECRET ?? workflows.admission_secret;
  if (!secret || secret.length < 32 || /^\$\{[^}]+\}$/.test(secret)) {
    throw new Error("ZAYTRA_WORKFLOW_ADMISSION_SECRET must contain at least 32 characters");
  }
  return secret;
}

/** Shared control plane settings for the API owner and all DBOS workers. */
export function resolveWorkflowControlConfig(
  config: Config,
  environment: NodeJS.ProcessEnv = process.env,
): { url: string; conductorKey: string } {
  const workflows = config.workflows;
  if (!workflows) {
    throw new Error("Workflow configuration is required by control plane");
  }
  const secret = resolveWorkflowAdmissionSecret(workflows, environment);
  const owner = resolveServiceRuntime(config, "workflow-control");
  const port = config.services[owner.configuredServiceName]?.ports?.conductor;
  if (!port || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("workflow-control.ports.conductor must be a valid TCP port");
  }
  const endpoint = new URL("/conductor/v1alpha1", owner.brokerBaseUrl);
  endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
  endpoint.port = String(port);
  const url = new URL(environment.DBOS_CONDUCTOR_URL?.trim() || endpoint.toString());
  if (
    !["ws:", "wss:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "DBOS_CONDUCTOR_URL must be a WebSocket base URL without credentials, query or fragment",
    );
  }
  const deriveKey = (purpose: string) =>
    createHmac("sha256", secret)
      .update(
        JSON.stringify([
          "zaytra-workflow-control",
          purpose,
          config.global.environment,
          workflows.app_name,
          workflows.schema ?? "dbos",
        ]),
      )
      .digest("hex");
  return {
    url: url.toString().replace(/\/+$/, ""),
    conductorKey: environment.DBOS_CONDUCTOR_KEY?.trim() || deriveKey("conductor"),
  };
}

/** Each DBOS application gets its own credential from the shared stack secret. */
export function workflowConductorKey(baseKey: string, applicationName: string): string {
  return createHmac("sha256", baseKey)
    .update(JSON.stringify(["zaytra-runtime-conductor", applicationName]))
    .digest("hex");
}
