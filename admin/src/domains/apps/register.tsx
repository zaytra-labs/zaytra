import dynamic from "next/dynamic";
import { registerModule } from "@/registry";

const ExtensionPage = dynamic(() => import("./runtime/extension-page"));

registerModule({
  localization: { scopes: ["apps"] },
  key: "admin-extension-pages",
  domain: "system",
  items: [
    {
      key: "admin-app-page",
      path: "/:orgName/:projectName/apps/:appCode{/*path}",
      component: ExtensionPage,
    },
    {
      key: "admin-module-page",
      path: "/:orgName/:projectName/modules/:module{/*path}",
      component: ExtensionPage,
    },
  ],
});

registerModule({
  localization: { scopes: ["apps"] },
  key: "admin-apps",
  domain: "system",
  items: [],
});
