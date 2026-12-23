// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parse } from "graphql";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AdminSdk } from "zaytra/admin";
import { AdminSdkProvider, useAdminSdk, useOrganizationContext } from "@/sdk/context";
import { WorkspaceExtensions } from "./workspace-extensions";
import { extensionRegistry } from "./registry/extension-registry";

const client = { query: vi.fn(async () => ({ data: { value: 1 } })), mutate: vi.fn() };
const catalog = vi.fn();
const mounted = new Map<string, AdminSdk>();
const operation = parse("query Example { value }");

vi.mock("@apollo/client/react", () => ({
  useApolloClient: () => client,
  useQuery: (...args: unknown[]) => catalog(...args),
}));
vi.mock("@/registry/path-params-context", () => ({
  usePathParams: () => {
    throw Error("No project route");
  },
}));
vi.mock("./host/ui/data-grid", () => ({ ExtensionDataGrid: () => null }));
vi.mock("./host/ui/page-layout", () => ({ ExtensionPageLayout: () => null }));
vi.mock("./host/ui/modal-layout", () => ({ ExtensionModalLayout: () => null }));
vi.mock("./host/ui/loading-content", () => ({ ExtensionLoadingContent: () => null }));
vi.mock("./extension-boundary", () => ({
  ExtensionBoundary: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("./admin-slot", () => ({
  RemoteContribution: ({ active, module }: { active: { sdk: AdminSdk }; module: string }) => (
    <AdminSdkProvider sdk={active.sdk}>
      <View name={module} />
    </AdminSdkProvider>
  ),
}));

function WorkspaceView() {
  const org = useOrganizationContext();
  return <span>{org.orgName}</span>;
}
function View({ name }: { name: string }) {
  const sdk = useAdminSdk();
  mounted.set(name, sdk);
  return <WorkspaceView />;
}
const descriptor = {
  module: "billing",
  key: "service:billing",
  displayName: "Billing",
  description: "",
  version: "demo",
  sdkVersionRange: "^4.0.0",
  locales: [],
  remote: {
    name: "zaytra_service_billing",
    manifestUrl: "/_zaytra/admin/modules/billing/mf-manifest.json",
    contentHash: "a".repeat(64),
  },
};
function slot(slot: string, id: string, label: string | null = null) {
  return { slot, id, label, order: 10, module: "./" + id, requiredScopes: [], providerCodes: [] };
}
let element: HTMLDivElement;
let root: Root;
beforeEach(() => {
  mounted.clear();
  vi.clearAllMocks();
  element = document.createElement("div");
  root = createRoot(element);
});
afterEach(() => {
  act(() => root.unmount());
});

it("SC-axr7 mounts workspace views without project selection and disposes them on a switch", async () => {
  catalog.mockReturnValue({
    data: {
      adminExtensions: [
        {
          ...descriptor,
          owner: { kind: "SERVICE", code: "billing" },
          scope: "organization",
          page: null,
          modals: [],
          installationId: null,
          navigation: [],
          grantedScopes: [],
          icon: null,
          slots: [
            slot("workspace.organization.tabs", "invoices", "Invoices"),
            slot("workspace.organization.sections", "overview"),
          ],
        },
      ],
    },
  });
  await act(async () =>
    root.render(<WorkspaceExtensions key="a" organizationId="a" orgName="one" />),
  );
  expect(element.textContent).toBe("oneInvoicesone");
  expect(catalog).toHaveBeenCalledWith(expect.anything(), { fetchPolicy: "no-cache" });
  const sdk = mounted.get("./overview")!;
  expect(sdk.context).toEqual({
    scope: "organization",
    organizationId: "a",
    orgName: "one",
    grantedScopes: [],
  });
  expect(await sdk.graphql.query(operation, {})).toEqual({ value: 1 });
  expect(extensionRegistry.getAll()).toEqual([]);
  catalog.mockReturnValue({ data: { adminExtensions: [] } });
  await act(async () =>
    root.render(<WorkspaceExtensions key="b" organizationId="b" orgName="two" />),
  );
  expect(element.textContent).toBe("");
  expect(() => sdk.graphql.query(operation, {})).toThrow(/disposed/);
});
