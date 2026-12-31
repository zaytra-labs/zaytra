import type { Config } from "./schema.js";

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
