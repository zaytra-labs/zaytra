import { randomUUID } from "node:crypto";
import {
  adminOrigin,
  failOperation,
  observeGraphql,
  openAdmin,
  openOps,
  openWorkspace,
  opsOrigin,
  row,
  rowAction,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { memberSession } from "../../../../fixtures/membership.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: "UI-acdn",
    surface: "Query.tenantInstance",
    aspect: "auth-forbidden",
    title: "a foreign organization is closed and an unknown project leads to the workspace",
  },
  async ({ page, request, endpoints }) => {
    const foreign = await memberSession(request, endpoints);
    const { organization } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const { name } = foreign.project;
    await page.goto(`${adminOrigin}/${name}/${name}/files`);
    await expect(page.getByText("Access denied")).toBeVisible();
    await page.getByRole("link", { name: "Go to workspace" }).click();
    await expect(page).toHaveURL(adminOrigin + "/workspace");
    await expect(row(page, name)).toHaveCount(0);

    await page.goto(`${adminOrigin}/${organization}/unknown-${randomUUID()}/files`);
    await expect(page).toHaveURL(adminOrigin + "/workspace");
    const notice = page.getByText(
      "This organization or project is unavailable. Select another workspace.",
    );
    await expect(notice).toBeVisible();
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(notice).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: "UI-achd",
    aspect: "auth-forbidden",
    title: "a project held by an operator is closed until the hold is cleared",
  },
  async ({ page, request, endpoints, browser }) => {
    const { organization, projectPath } = await openWorkspace(
      { page, request, endpoints },
      () => "/workspace",
    );
    const operator = await recipientAccount(request, endpoints);
    const context = observeGraphql(await browser.newContext());
    try {
      const ops = await context.newPage();
      await openOps(ops, endpoints.databases.business, operator, "Admin", "/projects");
      const change = async (action: "Set hold" | "Clear hold") => {
        await rowAction(ops, row(ops, organization), action);
        const dialog = ops.getByRole("dialog");
        await dialog.getByLabel(/^Reason/).fill("Checked");
        await dialog.getByRole("button", { name: action, exact: true }).click();
        await expect(dialog).toBeHidden();
      };
      await change("Set hold");
      await page.goto(adminOrigin + projectPath + "/files");
      await expect(page.getByText(/^Access to this workspace is suspended\./)).toBeVisible();
      await expect(page).toHaveURL(adminOrigin + "/workspace");
      await ops.goto(opsOrigin + "/projects");
      await change("Clear hold");
      await page.goto(adminOrigin + projectPath + "/files");
      await expect(page.getByText("No files yet")).toBeVisible();
    } finally {
      await context.close();
    }
  },
);

zaytraTest(
  {
    ui: "UI-acnf",
    aspect: "recovery",
    title: "a user leaves the not-found page and reloads a project that did not load",
  },
  async ({ page, request, endpoints }) => {
    const { projectPath } = await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    await page.goto(adminOrigin + projectPath + "/unknown/page");
    await page.getByRole("button", { name: "Go Back" }).click();
    await expect(page).toHaveURL(/\/workspace\/[^/]+$/);

    await page.goto(adminOrigin + projectPath + "/apps/unknown");
    await expect(page.getByTestId("app-not-active")).toContainText("App is not active");

    const restore = await failOperation(page, "CurrentProject");
    await page.goto(adminOrigin + projectPath + "/files");
    const retry = page.getByRole("button", { name: "Retry" });
    await expect(retry).toBeVisible();
    await restore();
    await retry.click();
    await expect(page.getByText("No files yet")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-acpc",
    aspect: "happy-path",
    title: "a user without an organization reaches only the own pages",
  },
  async ({ page, request, endpoints }) => {
    const account = await recipientAccount(request, endpoints);
    await openAdmin(page, account, "/workspace");
    await expect(page.getByText("No organizations found")).toBeVisible();
    await page.getByRole("link", { name: "Account" }).click();
    await expect(page).toHaveURL(adminOrigin + "/profile");
  },
);
