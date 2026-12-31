import {
  chooseFutureDate,
  mailed,
  openOps,
  row,
  useAdminBrowser,
  withMailbox,
} from "../../../../fixtures/admin-browser.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: ["UI-oset", "UI-omnt", "UI-olmi", "UI-ontc", "UI-oeml"],
    surface: "ops:Mutation.testSystemMail",
    aspect: "happy-path",
    title: "an Owner changes the installation settings, maintenance, limits and notices",
  },
  async ({ page, request, endpoints }) => {
    const owner = await recipientAccount(request, endpoints);
    await withMailbox(async (mailbox) => {
      await openOps(page, endpoints.databases.business, owner, "Owner", "/settings");
      const name = page.getByLabel(/^Installation name/);
      const save = page.getByRole("button", { name: "Save settings" });
      const initial = await name.inputValue();
      await name.fill("");
      await save.click();
      await expect(page.getByText("Enter a name")).toBeVisible();
      await page.getByRole("button", { name: "Discard" }).first().click();
      await expect(name).toHaveValue(initial);
      await name.fill("Browser cloud");
      await save.click();
      await expect(page.getByText("Settings saved; runtimes are applying them")).toBeVisible();
      await page.reload();
      await expect(name).toHaveValue("Browser cloud");

      const maintenance = page.getByRole("switch", { name: "Maintenance mode" });
      const saveMaintenance = page.getByRole("button", { name: "Save maintenance" });
      const maintenanceSaved = page.getByText("Maintenance saved");
      await maintenance.click();
      await saveMaintenance.click();
      await expect(page.getByText("Tell tenants why access is closed")).toBeVisible();
      await page.getByLabel(/^Banner/).fill("Upgrade in progress");
      await saveMaintenance.click();
      await expect(page.getByText("On. Tenants cannot work.")).toBeVisible();
      await expect(maintenanceSaved).toBeVisible();
      await page.reload();
      await expect(maintenance).toBeChecked();
      await maintenance.click();
      await saveMaintenance.click();
      await expect(maintenanceSaved).toBeVisible();
      await page.reload();
      await expect(maintenance).not.toBeChecked();

      const limit = page.getByLabel("Value for iam.organizationsPerUser");
      const saveLimits = page.getByRole("button", { name: "Save limits" });
      await limit.fill("");
      await expect(page.getByText("Enter a value")).toBeVisible();
      await expect(saveLimits).toBeDisabled();
      await limit.fill("37");
      await limit.blur();
      await saveLimits.click();
      await expect(page.getByText("Instance limits saved")).toBeVisible();
      await page.reload();
      await expect(limit).toHaveValue("37");

      await page.getByRole("button", { name: "Send test email" }).click();
      await expect(page.getByText("Test email sent")).toBeVisible();
      await mailed(mailbox, owner.email, /\S/u);

      const schedule = page.getByRole("button", { name: "Schedule notice" });
      await schedule.click();
      await expect(page.getByText("Enter a subject")).toBeVisible();
      await page.getByLabel(/^Subject/).fill("Planned upgrade");
      await page.getByLabel(/^Text/).fill("The platform is upgraded.");
      await chooseFutureDate(page, "Send at, UTC");
      await schedule.click();
      await expect(row(page, "Planned upgrade")).toContainText("Scheduled");
    });
  },
);
