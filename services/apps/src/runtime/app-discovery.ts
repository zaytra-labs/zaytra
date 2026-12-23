import { AppManifestSchema, type ZaytraAppDefinition } from "@zaytra/app-sdk";
import type { HostedAppDefinition } from "@zaytra/app-graphql-runtime";
import type { WorkflowDeclaration } from "@zaytra/service-config";
import { getServiceConfig, isLive } from "@zaytra/service-config";
import { loadUnitRegistry } from "@zaytra/service-config/platform";
import { admitApp } from "./app-admission.js";

interface AppApplicationConfig {
  readonly enabled?: boolean;
  readonly approval?: unknown;
  /** Ends the use of a disabled App: the host revokes every secret of its installations. */
  readonly withdrawn?: boolean;
  readonly module?: unknown;
}

/** The App module is taken only from unit manifests; the legacy `module` key is rejected. */
export function assertAppApplicationConfig(code: string, config: AppApplicationConfig): void {
  if (Object.hasOwn(config, "module")) {
    throw new Error(
      `services.apps.applications.${code}.module is not supported: Apps are loaded from the platform and project manifests`,
    );
  }
  if (config.withdrawn && config.enabled !== false) {
    throw new Error(`services.apps.applications.${code}.withdrawn needs enabled: false`);
  }
}

/** Codes of Apps whose use has ended in this deployment. */
export function withdrawnApps(): readonly string[] {
  return Object.entries(configuredApplications())
    .filter(([, config]) => config?.withdrawn === true)
    .map(([code]) => code);
}

function configuredApplications(): Record<string, AppApplicationConfig | undefined> {
  return (
    (getServiceConfig("apps").service.applications as
      Record<string, AppApplicationConfig | undefined> | undefined) ?? {}
  );
}

let discovered: Promise<readonly HostedAppDefinition[]> | undefined;

/**
 * Apps of this deployment. Every enabled `services.apps.applications.<code>` entry names an App
 * from the unit registry (the platform manifest and the project's `project.json`), where the App
 * code is its directory name; the Apps service itself lists no App. Discovery runs once per
 * process and is shared by the deployment declaration and the host.
 */
export function discoverApps(): Promise<readonly HostedAppDefinition[]> {
  discovered ??= loadConfiguredApps();
  return discovered;
}

async function loadConfiguredApps(): Promise<readonly HostedAppDefinition[]> {
  const applications = configuredApplications();
  const live = isLive(getServiceConfig("apps").global);
  const registry = loadUnitRegistry();
  const apps: HostedAppDefinition[] = [];
  for (const [code, config] of Object.entries(applications)) {
    if (config) {
      assertAppApplicationConfig(code, config);
    }
    if (!config || config.enabled === false) {
      continue;
    }
    const unit = registry.apps.get(code);
    if (!unit) {
      throw new Error(`App "${code}" is not listed in ${registry.manifests.join(" or ")}`);
    }
    const loaded = (await import(unit.entryUrl)) as { default?: ZaytraAppDefinition };
    const definition = loaded.default;
    if (!definition || typeof definition.create !== "function") {
      throw new Error(`App "${code}" entry ${unit.entry} does not export an App definition`);
    }
    const manifest = AppManifestSchema.parse(definition.manifest);
    const definedCode = manifest.code;
    if (definedCode !== code) {
      throw new Error(
        `App directory "${code}" must contain App "${code}", but its manifest defines "${definedCode}"`,
      );
    }
    admitApp(manifest, config.approval, live);
    apps.push(Object.freeze({ definition, moduleUrl: unit.entryUrl }));
  }
  return Object.freeze(apps);
}

/** DBOS instance name of an App workflow or saga; also its declaration's `configName`. */
export function appWorkflowInstanceName(appCode: string, name: string): string {
  return ["App", appCode, "workflow", name].join("_").replace(/[^A-Za-z0-9_]/g, "_");
}

/** Deployment declarations of the workflows every App manifest declares. */
export function appWorkflowDeclarations(
  definitions: readonly Pick<ZaytraAppDefinition, "manifest">[],
): WorkflowDeclaration[] {
  return definitions.flatMap(({ manifest }) =>
    Object.entries(manifest.workflows).map(([name, workflow]): WorkflowDeclaration => {
      const base = {
        name: `apps.${manifest.code}.${name}`,
        className: "AppWorkflowActivation",
        configName: appWorkflowInstanceName(manifest.code, name),
        policies: workflow.policies,
        ...(!workflow.policies.length
          ? {
              authorization: "tenant" as const,
              serviceAccess: { callers: ["apps"], scope: "project" as const },
            }
          : {}),
      };
      return workflow.execution === "queued"
        ? {
            ...base,
            execution: "queued",
            group: workflow.group!,
            queue: workflow.queue!,
            ...(workflow.partition ? { partition: workflow.partition } : {}),
          }
        : { ...base, execution: "direct", group: "api" };
    }),
  );
}
