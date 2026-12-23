import type { AppBroker, AppManifest, AppWorkflow } from "./index.js";

/**
 * Registers the handler of every workflow the manifest declares and the schedules of those with
 * `intervalMs`. The manifest's `workflows` drive registration, schedules and the host's deployment
 * declaration, so a handler without a declaration (or the reverse) fails at registration.
 */
export function registerAppWorkflows(
  broker: AppBroker,
  manifest: Pick<AppManifest, "workflows">,
  workflows: Readonly<Record<string, AppWorkflow>>,
): void {
  for (const name of Object.keys(workflows)) {
    if (!Object.hasOwn(manifest.workflows, name)) {
      throw new TypeError("APP_WORKFLOW_DECLARATION_REQUIRED");
    }
  }
  for (const name of Object.keys(manifest.workflows)) {
    if (!workflows[name]) {
      throw new TypeError("APP_WORKFLOW_HANDLER_REQUIRED");
    }
    broker.registerWorkflow(name, workflows[name]!);
  }
  for (const [name, declaration] of Object.entries(manifest.workflows)) {
    if (declaration.intervalMs !== undefined) {
      broker.registerSchedule(name, { workflow: name, intervalMs: declaration.intervalMs });
    }
  }
}
