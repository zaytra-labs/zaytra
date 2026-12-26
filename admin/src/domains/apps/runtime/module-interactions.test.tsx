// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FormattedMessage, IntlProvider } from "react-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AdminSdkProvider, usePermission } from "@/sdk/context";
import { ConfirmProvider, useConfirm } from "@/sdk/ui/confirm";
import { createNavGroups, navigationCrumbs } from "@/layouts/shell/navigation";
import { ExtensionScope } from "./extension-scope";
import { sidebarContributions } from "./extensions-host-provider";
import { createExtensionSdk, type CreateExtensionSdkOptions } from "./host/create-sdk";
import type { AdminExtensionDescriptor } from "zaytra/admin";

vi.mock("@/registry/modules-context", () => ({ modulesContext: { keys: () => [] } }));

let element: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  element = document.createElement("div");
  root = createRoot(element);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it("SC-ax81: an explicit module root does not match sibling links or their crumbs", () => {
  const descriptor: AdminExtensionDescriptor = {
    scope: "project",
    installationId: null,
    displayName: "Bookings",
    description: "",
    icon: null,
    version: "demo",
    sdkVersionRange: "^4.0.0",
    remote: {
      name: "bookings",
      manifestUrl: "/bookings/mf-manifest.json",
      contentHash: "a".repeat(64),
    },
    modals: [],
    slots: [],
    grantedScopes: [],
    locales: [],
    key: "service:bookings",
    owner: { kind: "service", code: "bookings" },
    module: "bookings",
    page: { module: "./page", defaultPath: null },
    navigation: ["", "calendar"].map((path, order) => ({
      id: String(order),
      domain: "sales",
      path,
      label: path || "Home",
      order,
    })),
  };
  const { domains } = sidebarContributions([{ descriptor }]);
  for (const [suffix, label] of [
    ["", "Home"],
    ["/calendar", "calendar"],
  ]) {
    const groups = createNavGroups(domains, {
      pathname: "/acme/demo/modules/bookings" + suffix,
      resolvePath: (path) => path,
      formatLabel: (text) => text,
    });
    expect(
      groups.flatMap((group) =>
        group.items.filter((item) => item.active).map((item) => item.label),
      ),
    ).toEqual([label]);
    expect(navigationCrumbs(groups).at(-1)?.label).toBe(label);
  }
});

it("SC-ax82: confirm renders the caller's messages alongside the shell defaults", async () => {
  function Module() {
    const confirm = useConfirm();
    return (
      <button
        onClick={() =>
          void confirm({
            title: <FormattedMessage id="booking.title" />,
            content: <FormattedMessage id="booking.body" />,
            okText: <FormattedMessage id="booking.yes" />,
          })
        }
      >
        Open
      </button>
    );
  }
  await act(async () =>
    root.render(
      <IntlProvider
        locale="en"
        messages={{ "admin.core.confirm.close": "Close", "admin.core.confirm.cancel": "Cancel" }}
      >
        <ConfirmProvider>
          <IntlProvider
            locale="en"
            messages={{
              "booking.title": "Remove booking?",
              "booking.body": "This is final.",
              "booking.yes": "Remove",
            }}
          >
            <Module />
          </IntlProvider>
        </ConfirmProvider>
      </IntlProvider>,
    ),
  );
  await act(async () => element.querySelector("button")!.click());
  const text = document.querySelector('[role="alertdialog"]')?.textContent;
  expect(text).toContain("Remove booking?");
  expect(text).toContain("This is final.");
  expect(text).toContain("Cancel");
  expect(text).toContain("Remove");
  expect(text).not.toContain("booking.");
});

it("SC-ax83: user permission follows the active target and ignores a late grant", async () => {
  const query = vi.fn();
  const scope = new ExtensionScope("bookings");
  const sdk = createExtensionSdk({
    scope,
    context: {
      scope: "project",
      orgName: "acme",
      projectName: "test",
      grantedScopes: ["project.bookings:write"],
    },
    projectTarget: { organizationId: "org-id", projectId: "project-id" },
    graphql: { query, mutate: vi.fn() },
    modals: {},
    navigation: {},
    notifications: {},
    ui: {},
    extension: {},
  } as unknown as CreateExtensionSdkOptions);
  function Controls({ action }: { action: string }) {
    const { allowed, loading } = usePermission("project.bookings", action);
    if (loading) {
      return <span>loading</span>;
    }
    return <span>{allowed ? "allowed" : "hidden"}</span>;
  }
  const render = (action: string) =>
    act(async () =>
      root.render(
        <AdminSdkProvider sdk={sdk}>
          <Controls action={action} />
        </AdminSdkProvider>,
      ),
    );
  const grant = { authorizationCheck: { allowed: true } };
  query.mockResolvedValueOnce(grant);
  await render("read");
  expect(element.textContent).toBe("allowed");
  expect(query).toHaveBeenCalledWith(
    expect.anything(),
    {
      input: {
        organizationId: "org-id",
        domain: "project:project-id",
        resource: "project.bookings",
        action: "read",
      },
    },
    { fresh: true },
  );
  let resolve!: (value: unknown) => void;
  query.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  await render("write");
  expect(element.textContent).toBe("loading");
  query.mockResolvedValueOnce({ authorizationCheck: { allowed: false } });
  await render("admin");
  await act(async () => resolve(grant));
  expect(element.textContent).toBe("hidden");
  query.mockRejectedValueOnce(new Error("offline"));
  await render("read");
  expect(element.textContent).toBe("hidden");
  scope.dispose();
  await expect(sdk.checkPermission("project.bookings", "read")).rejects.toThrow(/disposed/);
});
