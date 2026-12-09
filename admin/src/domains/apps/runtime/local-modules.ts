import type { ComponentType } from "react";
import { localAdminRemote } from "@zaytra/admin-contract/descriptor";
import { registerLocalExtensionModule } from "./federation/load-remote-module";

/**
 * Modules of an App built into the shell: the descriptor comes from the backend with remote `local:<code>`, and
 * the components are taken from here. Only for built-in platform Apps.
 */
export function registerBuiltInAppModules(
  appCode: string,
  modules: Record<string, () => Promise<{ default: ComponentType<never> }>>,
): void {
  // The App module matches its code.
  const { name } = localAdminRemote({ kind: "app", code: appCode }, appCode);
  for (const [module, load] of Object.entries(modules)) {
    registerLocalExtensionModule(name, module, load);
  }
}
