import type { Page } from "@playwright/test";
import {
  asOperator,
  chooseFutureDate,
  chooseFutureDay,
  confirmAction,
  openOps,
  openOpsOrganization,
  opsOrigin,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { memberSession } from "../../../../fixtures/membership.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const apply = (page: Page) => page.getByRole("button", { name: "Apply changes" });
const members = "iam.members";

async function openLimits(page: Page, handle: string) {
  await openOpsOrganization(page, handle);
  await page.getByRole("link", { name: "Limits and usage" }).click();
  await expect(
    page
      .getByLabel("Mode for " + members)
      .or(row(page, members))
      .first(),
  ).toBeVisible();
}

async function mode(page: Page, key: string, option: string) {
  await page.getByLabel("Mode for " + key).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** The owning service reports the use of a new organization within 15 seconds. */
async function usage(page: Page, key: string, text: string) {
  await expect(async () => {
    await page.reload();
    await expect(row(page, key).first()).toContainText(text, { timeout: 3000 });
  }).toPass({ timeout: 45000 });
}

async function hard(page: Page, key: string, value: string) {
  await mode(page, key, "Hard");
  const input = page.getByLabel("Value for " + key, { exact: true });
  await input.fill(value);
  await input.blur();
}

/** Apply the prepared changes with a reason. */
async function save(page: Page, reason: string) {
  await page.getByLabel(/^Reason/).fill(reason);
  await apply(page).click();
  await confirmAction(page, "Apply");
  await expect(page.getByText("Change accepted").first()).toBeVisible();
  await expect(apply(page)).toHaveCount(0);
}

zaytraTest(
  {
    ui: "UI-oled",
    surfaces: [
      "ops:Query.entitlementState",
      "ops:Query.operatorBillingAccount",
      "ops:Mutation.applyEntitlements",
    ],
    aspect: "error",
    title: "an override is checked while it is edited and can be discarded before it is applied",
  },
  async ({ page, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Admin");
    await openLimits(page, project.name);
    await usage(page, "iam.projects", "1 of 5");
    await expect(row(page, "media.maxFileBytes").first()).toContainText("Checked on each request");
    await expect(page.getByText("Nothing is scheduled.")).toBeVisible();

    await mode(page, members, "Hard");
    await expect(page.getByText("Enter a value")).toBeVisible();
    await expect(apply(page)).toBeDisabled();
    await mode(page, members, "Follow profile");
    await expect(apply(page)).toHaveCount(0);

    // The typed number stays when the unit changes, so it can leave the allowed range.
    const file = "media.maxFileBytes";
    const unit = page.getByLabel(`Unit for Value for ${file}`);
    const choose = async (option: string) => {
      await unit.click();
      await page.getByRole("option", { name: option, exact: true }).click();
    };
    await mode(page, file, "Hard");
    await choose("MB");
    await page.getByLabel("Value for " + file, { exact: true }).fill("40");
    await choose("GB");
    await expect(page.getByText("Out of the range the limit allows")).toBeVisible();
    await expect(apply(page)).toBeDisabled();
    await choose("MB");
    await expect(apply(page)).toBeEnabled();
    await page.getByRole("button", { name: "Discard" }).click();
    await expect(apply(page)).toHaveCount(0);

    await hard(page, members, "30");
    await page.getByLabel(`Last day for ${members}, UTC`).click();
    await chooseFutureDay(page);
    await page.getByLabel(/^Reason/).fill("Trial");
    await apply(page).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByText(/^Apply changes to /)).toBeVisible();
    await expect(dialog.getByText(/→ 30 until /)).toBeVisible();
    await expect(dialog.getByText("Immediately")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByLabel("Value for " + members)).toHaveValue("30");
    await save(page, "Trial");
    await usage(page, members, "1 of 30");
  },
);

zaytraTest(
  {
    ui: "UI-olsc",
    aspect: "error",
    title: "a change over a scheduled one is refused until the operator replaces it",
  },
  async ({ page, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Owner");
    await openLimits(page, project.name);
    await hard(page, members, "60");
    await page.getByLabel("Takes effect").click();
    await page.getByRole("option", { name: "On a date" }).click();
    await chooseFutureDate(page, "Date and time, UTC");
    await save(page, "Planned growth");
    await expect(row(page, members + " 60")).toBeVisible();

    await hard(page, members, "45");
    await page.getByLabel(/^Reason/).fill("Sooner");
    await apply(page).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByText("Kept", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(dialog.getByText("Operation rejected")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("checkbox", { name: "Replace a pending change" }).check();
    await save(page, "Sooner");
    await usage(page, members, "1 of 45");
    await expect(page.getByText("Nothing is scheduled.")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-olmv",
    surfaces: [
      "ops:Query.entitlementProfiles",
      "ops:Mutation.saveProfile",
      "ops:Mutation.publishProfile",
    ],
    aspect: "happy-path",
    title: "an organization moves to a newly published version of its profile",
  },
  async ({ page, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Owner", "/profiles/free");
    await hard(page, members, "25");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    const publish = page.getByRole("button", { name: /^Publish v[0-9]+$/ });
    const version = (await publish.innerText()).replace("Publish ", "");
    await publish.click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: /^Publish/ })
      .click();
    await expect(page.getByText(`Version ${version.slice(1)} published`)).toBeVisible();

    // Publishing does not move an organization on its own.
    await openLimits(page, project.name);
    await expect(row(page, members).first()).not.toContainText("of 25");
    await page.getByRole("button", { name: `Move to the published ${version}` }).click();
    await save(page, "New terms");
    await usage(page, members, "1 of 25");
    await expect(page.locator("#ops-assign-profile")).toContainText(`free · ${version} (current)`);
  },
);

zaytraTest(
  {
    ui: "UI-olro",
    aspect: "auth-forbidden",
    title: "Support and Auditor read the limits but cannot change or deliver them",
  },
  async ({ browser, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    for (const role of ["Support", "Auditor"] as const) {
      await asOperator({ browser, request, endpoints }, role, async (page) => {
        await openLimits(page, project.name);
        await expect(row(page, members).first()).toContainText("Follow profile");
        await expect(page.getByLabel("Mode for " + members)).toHaveCount(0);
        await expect(page.locator("#ops-assign-profile")).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Retry delivery" })).toHaveCount(0);
        await expect(page.getByText("Delivery to services")).toBeVisible();
        await page.goto(opsOrigin + "/organizations");
      });
    }
  },
);
