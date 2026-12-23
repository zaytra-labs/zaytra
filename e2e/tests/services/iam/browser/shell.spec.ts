import {
  adminOrigin,
  answerRequest,
  failOperation,
  openWorkspace,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { graphql } from "../../../../fixtures/graphql.js";
import { ProjectUpdateDocument } from "../../../../codegen/graphql.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: "UI-shnv",
    aspect: "happy-path",
    title: "the project menu, the navigation and the breadcrumbs open every section",
  },
  async ({ page, request, endpoints }) => {
    const { account, organization, projectPath } = await openWorkspace(
      { page, request, endpoints },
      (names) => `/${names.organization}/${names.project}/files`,
    );
    const navigation = page.getByRole("navigation", { name: "Main navigation" });
    const crumbs = page.getByTestId("shell-breadcrumbs");
    for (const [label, path] of [
      ["General", "/system/settings/general"],
      ["Notifications", "/system/notifications"],
      ["Apps", "/system/settings/apps"],
      ["Audit Log", "/system/activity/audit-log"],
      ["Files", "/files"],
    ]) {
      const link = navigation.getByRole("link", { name: label, exact: true });
      await link.click();
      await expect(page).toHaveURL(new RegExp(projectPath + path));
      await expect(link).toHaveAttribute("aria-current", "page");
      await expect(crumbs).toContainText("Migration");
    }

    const menu = page.getByTestId("project-menu").getByRole("button");
    await menu.click();
    await expect(page.getByTestId("project-menu-user-info")).toContainText(account.email);
    await page.getByTestId("project-menu-account").click();
    await expect(page).toHaveURL(adminOrigin + "/profile");
    await navigation.getByRole("link", { name: "Organizations" }).click();
    await expect(page).toHaveURL(adminOrigin + "/workspace");
    await row(page, organization).click();
    await crumbs.getByRole("link", { name: "Organizations" }).click();
    await expect(page).toHaveURL(adminOrigin + "/workspace");
  },
);

zaytraTest(
  {
    ui: "UI-shsb",
    aspect: "happy-path",
    title: "a collapsed sidebar stays collapsed and keeps the names of its items",
  },
  async ({ page, request, endpoints }) => {
    await openWorkspace(
      { page, request, endpoints },
      (names) => `/${names.organization}/${names.project}/files`,
    );
    const sidebar = page.getByTestId("app-sidebar");
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(sidebar).toHaveAttribute("data-collapsed", "true");
    await page.reload();
    await expect(sidebar).toHaveAttribute("data-collapsed", "true");
    const files = sidebar.getByRole("link", { name: "Files", exact: true });
    await files.hover();
    await expect(page.getByRole("tooltip")).toHaveText("Files");
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await expect(sidebar).not.toHaveAttribute("data-collapsed", "true");
  },
);

zaytraTest(
  {
    ui: "UI-shrf",
    aspect: "recovery",
    title: "the refresh button loads changes made elsewhere and reports a failure",
  },
  async ({ page, request, endpoints }) => {
    const { project, headers } = await openWorkspace(
      { page, request, endpoints },
      (names) => `/${names.organization}/${names.project}/system/settings/general`,
    );
    const identity = page.getByTestId("project-identity-card");
    await expect(identity.getByText("Migration", { exact: true })).toBeVisible();
    const { projectUpdate } = await graphql(
      request,
      endpoints.gateway,
      ProjectUpdateDocument,
      {
        projectId: project.id,
        operations: { identity: { name: project.name, displayName: "Changed elsewhere" } },
      },
      headers,
    );
    expect(projectUpdate.userErrors).toEqual([]);
    const refresh = page.getByTestId("shell-refresh-button");
    await refresh.click();
    await expect(identity.getByText("Changed elsewhere")).toBeVisible();

    await failOperation(page, "GeneralSettings");
    await refresh.click();
    await expect(page.getByText("Could not refresh the data")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-shmd",
    aspect: "error",
    title: "a changed window asks before it closes, and a saving window cannot be closed",
  },
  async ({ page, request, endpoints }) => {
    await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const dialog = page.getByRole("dialog");
    const open = page.getByTestId("data-layout-create-button");
    await open.click();
    await dialog.getByRole("button", { name: "Close modal" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();

    await open.click();
    await dialog.locator('input[name="displayName"]').fill("Kept text");
    await dialog.getByRole("button", { name: "Close modal" }).click();
    const leave = page.getByRole("alertdialog");
    await expect(leave.getByRole("heading", { name: "Unsaved changes" })).toBeVisible();
    await leave.getByRole("button", { name: "Stay" }).click();
    await expect(dialog.locator('input[name="displayName"]')).toHaveValue("Kept text");

    // The answer waits until the test has tried to close the window.
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    await page.route("**/graphql", async (route) => {
      if (route.request().postDataJSON()?.operationName === "CreateOrganization") {
        await waiting;
        await answerRequest(route, { status: 503, json: {} });
      } else {
        await route.fallback();
      }
    });
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Close modal" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(leave).toHaveCount(0);
    answer();
    await expect(page.getByTestId("form-error-transport")).toBeVisible();
    await page.keyboard.press("Escape");
    await leave.getByRole("button", { name: "Leave" }).click();
    await expect(dialog).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: "UI-shlc",
    aspect: "recovery",
    title: "a language whose texts did not load can be loaded again",
  },
  async ({ page, request, endpoints }) => {
    await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const chunks = "**/_next/static/chunks/**";
    await page.getByTestId("shell-locale-menu").click();
    await page.route(chunks, (route) => route.abort());
    await page.getByRole("menuitem", { name: "Deutsch" }).click();
    const failure = page.getByRole("alert").filter({ hasText: "Unable to load translations" });
    await expect(failure).toBeVisible();
    await page.unroute(chunks);
    await failure.getByRole("button", { name: "Retry" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page.getByTestId("workspace-sidebar")).toBeVisible();
  },
);
