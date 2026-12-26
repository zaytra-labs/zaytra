import { readFileSync } from "node:fs";
import { relative } from "node:path";
import type { PlatformManifest } from "@zaytra/service-config/platform";

interface WorkflowSource {
  name: string;
  workflow: string;
  file: string;
}

/** DBOS registers class names process-wide, independently of qualified workflow names. */
export function workflowClassRegistry(root: string, platformManifest?: string) {
  const owners = new Map<string, string>();
  if (platformManifest) {
    const manifest: PlatformManifest = JSON.parse(readFileSync(platformManifest, "utf8"));
    for (const [service, unit] of Object.entries(manifest.services)) {
      for (const name of unit.workflowClasses ?? []) {
        owners.set(name, `platform service ${service}`);
      }
    }
  }
  return (workflows: readonly WorkflowSource[]) => {
    for (const { name, workflow, file } of workflows) {
      const source = `${workflow} (${relative(root, file)})`;
      const owner = owners.get(name);
      if (owner) {
        throw new Error(
          `${source}: workflow class ${name} conflicts with ${owner}. Rename the class.`,
        );
      }
      owners.set(name, source);
    }
  };
}
