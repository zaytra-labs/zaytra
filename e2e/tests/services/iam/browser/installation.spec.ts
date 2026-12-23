import type { Page } from "@playwright/test";
import {
  adminOrigin,
  observeGraphql,
  openAdmin,
  openOps,
  openWorkspace,
  opsOrigin,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const createButton = (page: Page) => page.getByTestId("data-layout-create-button");

zaytraTest(
  {
    ui: "UI-orgr",
    aspect: "auth-forbidden",
    title: "the installation decides who may create an organization",
  },
  async ({ page, request, endpoints, browser }) => {
    const database = endpoints.databases.business;
    const user = await recipientAccount(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    await openAdmin(page, user, "/workspace");
    await expect(createButton(page)).toBeVisible();

    const context = observeGraphql(await browser.newContext());
    const ops = await context.newPage();
    const choose = async (option: string) => {
      await ops.goto(opsOrigin + "/settings");
      await ops.getByRole("radio", { name: new RegExp("^" + option) }).click();
      await ops.getByRole("button", { name: "Save settings" }).click();
      await expect(ops.getByText("Settings saved; runtimes are applying them")).toBeVisible();
      await expect(ops.getByText("Installed on every runtime")).toBeVisible({ timeout: 60000 });
    };
    try {
      await openOps(ops, database, operator, "Owner", "/settings");
      await choose("Closed");
      await page.reload();
      await expect(page.getByText("New organization registration is closed.")).toBeVisible();
      await expect(createButton(page)).toHaveCount(0);
      await choose("Invite only");
      await page.reload();
      await expect(
        page.getByText("You need an invitation to create an organization."),
      ).toBeVisible();
      await expect(createButton(page)).toHaveCount(0);
      await choose("Open");
      await page.reload();
      await expect(createButton(page)).toBeVisible();
    } finally {
      await context.close();
    }
  },
);

zaytraTest(
  {
    ui: "UI-mntn",
    surface: "ops:Mutation.setMaintenance",
    aspect: "auth-forbidden",
    title: "tenants see the maintenance banner and get their organizations back afterwards",
  },
  async ({ page, request, endpoints, browser }) => {
    const { organization } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const operator = await recipientAccount(request, endpoints);
    const context = observeGraphql(await browser.newContext());
    try {
      const ops = await context.newPage();
      await openOps(ops, endpoints.databases.business, operator, "Owner", "/settings");
      const mode = ops.getByRole("switch", { name: "Maintenance mode" });
      const save = ops.getByRole("button", { name: "Save maintenance" });
      await expect(ops.getByText("Off. Tenants work normally.")).toBeVisible();
      await expect(save).toBeDisabled();
      await mode.click();
      await ops.getByLabel(/^Banner/).fill("Back at noon");
      await save.click();
      await expect(ops.getByText("Maintenance saved")).toBeVisible();

      // An open page learns about the maintenance without a reload.
      const banner = page.getByRole("status").filter({ hasText: "Back at noon" });
      await expect(banner).toBeVisible({ timeout: 45000 });
      await expect(createButton(page)).toHaveCount(0);
      await page.goto(adminOrigin + "/workspace/" + organization);
      await expect(page.getByText("Organization not found")).toBeVisible();

      await mode.click();
      await save.click();
      await expect(ops.getByText("Off. Tenants work normally.")).toBeVisible();
      await expect(ops.getByText("Installed on every runtime")).toBeVisible({ timeout: 60000 });
      // The Admin reads the state again within half a minute.
      await expect(async () => {
        await page.goto(adminOrigin + "/workspace");
        await expect(row(page, organization)).toBeVisible();
      }).toPass({ timeout: 60000 });
      await expect(banner).toHaveCount(0);
    } finally {
      await context.close();
    }
  },
);
