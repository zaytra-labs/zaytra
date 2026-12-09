import { registerBuiltInAppModules } from "../runtime/local-modules";

// The App descriptor (page, modals) is declared in the `apps/zaytra-smtp` manifest; the shell provides the components.
registerBuiltInAppModules("zaytra-smtp", {
  "./Page": () => import("./src/page"),
  "./CreateSmtpConnectionModal": () => import("./src/modals/create-smtp-connection-modal"),
  "./SmtpDisconnectModal": () => import("./src/modals/smtp-disconnect-modal"),
});
