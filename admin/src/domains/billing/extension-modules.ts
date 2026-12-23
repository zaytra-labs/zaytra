import { localAdminRemote } from "@zaytra/admin-contract/descriptor";
import { registerLocalExtensionModule } from "@/domains/apps/runtime/federation/load-remote-module";

/**
 * Billing modules built into the shell. The workspace and the Ops console both mount them from the
 * descriptors that the backend returns for their surface.
 */
const billing = localAdminRemote({ kind: "service", code: "billing" }, "billing");
registerLocalExtensionModule(billing.name, "./page", () => import("./page"));
registerLocalExtensionModule(billing.name, "./operator", () => import("./operator"));
