import dynamic from "next/dynamic";
import { registerModule } from "@/registry";

registerModule({
  localization: { scopes: ["auth"] },
  key: "ops-sign-in",
  domain: "ops-auth",
  items: [
    {
      key: "ops-sign-in",
      path: "/sign-in",
      // The Admin form: the host selects the Ops client and offers only sign-in steps.
      component: dynamic(() => import("@/domains/auth/sign-in/sign-in-page")),
    },
  ],
});
