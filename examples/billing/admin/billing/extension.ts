import { defineAdminModule } from "zaytra/admin";

const requiredPermissions = [{ resource: "org.billing", action: "read" }];

export default defineAdminModule({
  service: "billing",
  exposes: {
    "./summary": "./src/summary.tsx",
    "./plan": "./src/plan.tsx",
    "./invoices": "./src/invoices.tsx",
  },
  extension: {
    displayName: "Billing",
    description: "Subscriptions and invoices from the demo provider",
    billingRecovery: { balance: "recoveryBalance", payment: "recoveryPayment" },
    slots: [
      {
        id: "summary",
        slot: "workspace.organization.sections",
        module: "./summary",
        requiredPermissions,
      },
      {
        id: "plan",
        slot: "workspace.organization.tabs",
        label: "Plan & Billing",
        order: 10,
        module: "./plan",
        requiredPermissions,
      },
      {
        id: "invoices",
        slot: "workspace.organization.tabs",
        label: "Invoices",
        order: 20,
        module: "./invoices",
        requiredPermissions,
      },
    ],
  },
});
