import { defineAdminModule } from "zaytra/admin";
import { invoicesNavigation } from "./src/navigation";

export default defineAdminModule({
  service: "billing",
  exposes: {
    "./page": "./src/page.tsx",
    "./settings-tab": "./src/settings-tab.tsx",
  },
  extension: {
    displayName: "Billing",
    page: { module: "./page" },
    navigation: [invoicesNavigation],
    slots: [
      {
        id: "billing-settings",
        slot: "project.settings.tabs",
        module: "./settings-tab",
        label: "Billing",
      },
    ],
  },
});
