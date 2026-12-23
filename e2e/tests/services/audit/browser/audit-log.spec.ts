import { adminOrigin, openWorkspace, useAdminBrowser } from "../../../../fixtures/admin-browser.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: ["UI-alog", "UI-afil", "UI-aorg"],
    aspect: "happy-path",
    title: "a user reads the project activity, its details and the organization history",
  },
  async ({ page, request, endpoints }) => {
    const { organization, projectPath } = await openWorkspace(
      { page, request, endpoints },
      () => "/workspace",
    );
    await page.goto(adminOrigin + projectPath + "/system/settings/general");
    const dialog = page.getByRole("dialog");
    await page.getByTestId("project-identity-card").getByRole("button", { name: "Edit" }).click();
    await dialog.locator('input[name="displayName"]').fill("Audited shop");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toBeHidden();

    // Events arrive through the outbox, so the first one can take a moment.
    const events = page.getByTestId("audit-event-summary");
    await expect(async () => {
      await page.goto(adminOrigin + projectPath + "/system/activity/audit-log");
      await expect(events.first()).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 30000 });
    await events.first().click();
    await expect(page.getByTestId("audit-event-details")).toBeVisible();

    const search = page.getByRole("searchbox");
    await search.fill("unknown-value");
    await search.press("Enter");
    await expect(page.getByText("No activity matches.")).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(events.first()).toBeVisible();

    await expect(async () => {
      await page.goto(adminOrigin + "/workspace/" + organization);
      await page.getByRole("button", { name: "Organization history" }).click();
      await expect(events.first()).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 30000 });
  },
);
