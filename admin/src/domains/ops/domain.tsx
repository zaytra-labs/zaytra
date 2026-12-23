import { LuActivity, LuLandmark, LuLayers, LuSettings, LuShield } from "react-icons/lu";
import { registerDomain } from "@/registry";
import { OpsAuthLayout } from "./shared/layouts/ops-auth-layout";
import { OpsLayout } from "./shared/layouts/ops-layout";

// The operator console: domains of the Ops surface only. Each sidebar domain is a group.
registerDomain({ key: "ops-auth", surface: "ops", layout: OpsAuthLayout });
registerDomain({ key: "ops-extensions", surface: "ops", layout: OpsLayout });
registerDomain({
  key: "ops-tenants",
  surface: "ops",
  layout: OpsLayout,
  sidebar: { label: "admin.navigation.ops.tenants", icon: <LuLandmark />, order: 1 },
});
registerDomain({
  key: "ops-entitlements",
  surface: "ops",
  layout: OpsLayout,
  sidebar: { label: "admin.navigation.ops.entitlements", icon: <LuLayers />, order: 2 },
});
registerDomain({
  key: "ops-access",
  surface: "ops",
  layout: OpsLayout,
  sidebar: { label: "admin.navigation.ops.access", icon: <LuShield />, order: 3 },
});
registerDomain({
  key: "ops-operations",
  surface: "ops",
  layout: OpsLayout,
  sidebar: { label: "admin.navigation.ops.operations", icon: <LuActivity />, order: 4 },
});
registerDomain({
  key: "ops-instance",
  surface: "ops",
  layout: OpsLayout,
  sidebar: { label: "admin.navigation.ops.instance", icon: <LuSettings />, order: 5 },
});
