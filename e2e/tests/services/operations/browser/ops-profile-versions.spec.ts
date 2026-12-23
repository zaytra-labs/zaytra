import type { Page } from "@playwright/test";
import {
  asOperator,
  confirmAction,
  failOperation,
  openOps,
  opsOrigin,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const members = "iam.members";

async function mode(page: Page, option: string) {
  await page.getByLabel("Mode for " + members).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function publish(page: Page, version: number) {
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved").first()).toBeVisible();
  const name = "Publish v" + version;
  await page.getByRole("button", { name, exact: true }).click();
  await confirmAction(page, name);
  await expect(page.getByText(`Version ${version} published`)).toBeVisible();
}

zaytraTest(
  {
    ui: "UI-opvr",
    aspect: "error",
    title: "a draft is compared with every published version before it is published",
  },
  async ({ page, request, endpoints }) => {
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Admin", "/profiles");
    const dialog = page.getByRole("dialog");
    // The code is checked against the saved profiles, so nothing is created before they are loaded.
    const restore = await failOperation(page, "EntitlementProfiles");
    await page.reload();
    await page.getByRole("button", { name: "New profile" }).click();
    const code = dialog.getByLabel(/^Code/);
    const create = dialog.getByRole("button", { name: "Create draft" });
    await code.fill("FREE");
    await expect(code).toHaveValue("free");
    await expect(create).toBeDisabled();
    await restore();
    await dialog.getByRole("button", { name: "Retry" }).click();
    await create.click();
    await expect(dialog.getByText("This code is in use")).toBeVisible();
    await code.fill("versions");
    await create.click();
    await expect(page.getByText("Draft created")).toBeVisible();
    await expect(page).toHaveURL(opsOrigin + "/profiles/versions");
    await expect(page.getByText("Nothing is published yet.")).toBeVisible();

    const save = page.getByRole("button", { name: "Save draft" });
    const value = page.getByLabel("Value for " + members);
    await expect(save).toBeDisabled();
    await mode(page, "Hard");
    await expect(page.getByText("Enter a value")).toBeVisible();
    await expect(save).toBeDisabled();
    await page.getByRole("button", { name: "Discard" }).click();
    await expect(value).toHaveCount(0);

    // A term may be missing from a draft but not from a version.
    await mode(page, "Not set");
    await save.click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    await page.getByRole("button", { name: "Publish v1" }).click();
    const confirm = page.getByRole("alertdialog");
    await confirm.getByRole("button", { name: "Publish v1" }).click();
    await expect(confirm.getByText("Operation rejected")).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel" }).click();

    await mode(page, "Hard");
    await value.fill("10");
    await value.blur();
    await publish(page, 1);
    await value.fill("20");
    await value.blur();
    await expect(page.getByText("1 term differs from v1")).toBeVisible();
    await expect(page.getByText(members + " goes from 10 to 20.")).toBeVisible();
    await expect(row(page, members)).toContainText("Changed");
    await publish(page, 2);
    await expect(page.getByText("The draft matches v2.")).toBeVisible();
    await page.getByRole("button", { name: "Compare with draft" }).click();
    await expect(page.getByText("1 term differs from v1")).toBeVisible();

    await value.fill("30");
    await value.blur();
    await save.click();
    // Only a saved draft can be published.
    await expect(page.getByRole("button", { name: "Publish v3" })).toBeEnabled();
    await page.goto(opsOrigin + "/profiles");
    await expect(page.getByText("Published version 2 · draft differs in 1 term")).toBeVisible();
    await expect(row(page, members).first()).toContainText("Draft: 30");
  },
);

zaytraTest(
  {
    ui: "UI-opvo",
    aspect: "auth-forbidden",
    title: "Support and Auditor read the profiles and the limit catalog",
  },
  async ({ browser, request, endpoints }) => {
    for (const role of ["Support", "Auditor"] as const) {
      await asOperator({ browser, request, endpoints }, role, async (page) => {
        await page.goto(opsOrigin + "/profiles");
        await expect(page.getByText("Published terms")).toBeVisible();
        await expect(page.getByText("Limit catalog")).toBeVisible();
        await expect(page.getByRole("button", { name: "New profile" })).toHaveCount(0);
        await page.getByRole("link", { name: "Open", exact: true }).first().click();
        await expect(row(page, members).first()).toBeVisible();
        await expect(page.getByLabel("Mode for " + members)).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Save draft" })).toHaveCount(0);
        await expect(page.getByRole("button", { name: /^Publish/ })).toHaveCount(0);
      });
    }
  },
);

zaytraTest(
  {
    ui: "UI-opvm",
    aspect: "recovery",
    title: "an unknown profile and a failed load are reported",
  },
  async ({ page, request, endpoints }) => {
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Owner", "/profiles/unknown");
    await expect(page.getByText("This profile does not exist.")).toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page).toHaveURL(opsOrigin + "/profiles");
    const restore = await failOperation(page, "EntitlementProfiles");
    await page.reload();
    await expect(page.getByTestId("error-state")).toBeVisible();
    await restore();
    await page.getByTestId("error-state-retry").click();
    await expect(page.getByText("free", { exact: true }).first()).toBeVisible();
  },
);
