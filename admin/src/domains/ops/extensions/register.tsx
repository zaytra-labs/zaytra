import dynamic from "next/dynamic";
import { registerModule } from "@/registry";

registerModule({
  localization: { scopes: ["ops"] },
  key: "ops-extension-pages",
  domain: "ops-extensions",
  items: [
    {
      key: "ops-extension-page",
      path: "/extensions/:extension/:slot",
      component: dynamic(() => import("@/domains/ops/shared/extensions/extension-page")),
    },
  ],
});
