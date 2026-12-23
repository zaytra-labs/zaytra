import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { ModuleRegistry } from "./registry";

const Page = () => null;
const Layout = ({ children }: { children: ReactNode }) => children;

function registry() {
  const modules = new ModuleRegistry();
  modules.registerDomain({
    key: "system",
    layout: Layout,
    sidebar: { label: "admin.navigation.system", order: 1 },
  });
  modules.registerDomain({
    key: "ops-tenants",
    surface: "ops",
    layout: Layout,
    sidebar: { label: "admin.navigation.ops.tenants", order: 1 },
  });
  modules.register({
    localization: { scopes: ["system"] },
    key: "settings",
    domain: "system",
    sidebar: { label: "admin.navigation.system.general" },
    items: [{ key: "settings", path: "/settings", component: Page }],
  });
  modules.register({
    localization: { scopes: ["ops"] },
    key: "ops-settings",
    domain: "ops-tenants",
    sidebar: {
      label: "admin.navigation.ops.settings",
      capability: "settings:write",
      activePaths: ["/settings/:section"],
    },
    items: [{ key: "ops-settings", path: "/settings", component: Page }],
  });
  return modules;
}

describe("ModuleRegistry surfaces", () => {
  it("matches a path only among the pages of the request's surface", () => {
    const modules = registry();
    expect(modules.matchPath("/settings")?.record.moduleKey).toBe("settings");
    expect(modules.matchPath("/settings", "ops")?.record.moduleKey).toBe("ops-settings");
  });

  it("builds the sidebar of one surface with the capability that hides an item", () => {
    const modules = registry();
    expect(modules.getSidebarItems().map((item) => item.key)).toEqual(["system"]);
    const [group] = modules.getSidebarItems("ops");
    expect(group?.key).toBe("ops-tenants");
    expect(group?.children?.[0]).toMatchObject({
      key: "ops-settings",
      path: "/settings",
      capability: "settings:write",
      activePaths: ["/settings/:section"],
    });
  });
});
