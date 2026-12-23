import {
  adminOrigin,
  confirmAction,
  openWorkspace,
  row,
  rowAction,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: ["UI-smcn", "UI-smst", "UI-smdc"],
    aspect: "happy-path",
    title: "a user adds, edits, activates and disconnects SMTP connections",
  },
  async ({ page, request, endpoints }) => {
    const { projectPath } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const dialog = page.getByRole("dialog");
    await page.goto(adminOrigin + projectPath + "/system/settings/apps");
    await row(page, "Mailer").click();
    await dialog.getByRole("button", { name: "Install app" }).click();
    await confirmAction(page, "Install app");
    await expect(dialog.getByRole("button", { name: "Suspend", exact: true })).toBeVisible({
      timeout: 30000,
    });

    const list = adminOrigin + projectPath + "/apps/zaytra-smtp";
    const add = async (name: string) => {
      await page.goto(list);
      await page.getByTestId("data-layout-create-button").click();
      const submit = dialog.getByRole("button", { name: "Add connection" });
      await expect(submit).toBeDisabled();
      await dialog.locator("#smtp-display-name").fill(name);
      await dialog.locator("#smtp-host").fill("smtp.example.test");
      await dialog.locator("#smtp-password").fill("test-credential");
      await submit.click();
      // The new connection opens with its settings; the stored credential is never returned.
      await expect(page.getByText("SMTP connection added")).toBeVisible();
      await expect(page.locator("#smtp-display-name")).toHaveValue(name);
      await expect(page.locator("#smtp-password")).toHaveValue("");
    };
    await add("Primary");
    await page.locator("#smtp-host").fill("mail.example.test");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("SMTP connection updated")).toBeVisible();
    await page.reload();
    await expect(page.locator("#smtp-host")).toHaveValue("mail.example.test");

    await add("Backup");
    await page.goto(list);
    // One connection delivers the email; making another one active replaces it.
    const inactive = page.getByRole("row").filter({ hasText: "Inactive" });
    const next = (await inactive.innerText()).includes("Backup") ? "Backup" : "Primary";
    await rowAction(page, row(page, next), "Make active");
    await expect(page.getByText("SMTP connection activated")).toBeVisible();
    await expect(inactive).not.toContainText(next);

    await rowAction(page, row(page, next), "Disconnect");
    const disconnect = dialog.getByRole("button", { name: "Disconnect connection" });
    await expect(disconnect).toBeDisabled();
    const confirmation = dialog.locator("#smtp-disconnect-confirmation");
    await confirmation.fill((await confirmation.getAttribute("placeholder"))!);
    await disconnect.click();
    await expect(row(page, next)).toContainText("Disconnected");
  },
);
