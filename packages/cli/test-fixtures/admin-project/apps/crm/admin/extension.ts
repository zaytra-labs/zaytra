import { defineAdminModule } from "zaytra/admin";

export default defineAdminModule({
  exposes: { "./page": "./src/page.tsx" },
  extension: {
    displayName: "CRM",
    page: { module: "./page" },
    navigation: [{ id: "crm", label: "CRM" }],
  },
});
