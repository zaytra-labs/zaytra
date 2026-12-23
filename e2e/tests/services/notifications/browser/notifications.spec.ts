import {
  adminOrigin,
  openWorkspace,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    sc: "SC-nd1a",
    ui: ["UI-ntfy", "UI-ntpl", "UI-nstf"],
    surfaces: ["Query.notificationStaffRecipients", "Mutation.notificationConfigurationUpdate"],
    aspect: "happy-path",
    title: "a user edits a notification template, previews it and opens the staff notifications",
  },
  async ({ page, request, endpoints }) => {
    const { projectPath } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const path = adminOrigin + projectPath + "/system/notifications";
    await page.goto(path);
    await expect(page.getByText("No delivery apps are installed")).toBeVisible();
    const definition = row(page, "Sign-in code");
    const dialog = page.getByRole("dialog");
    await definition.click();
    await expect(dialog.getByTestId("notification-template-body-editor")).toBeVisible();

    const subject = dialog.getByRole("textbox", { name: "Email subject" });
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    await subject.fill("");
    await save.click();
    await expect(dialog.getByText("Subject is required.")).toBeVisible();
    await subject.fill("Your personal code");
    await dialog.getByRole("radio", { name: "Preview" }).click();
    await expect(dialog.locator("iframe")).toBeVisible();
    await dialog.getByRole("radio", { name: "Variables" }).click();
    await expect(dialog.locator("iframe")).toHaveCount(0);
    await save.click();
    await expect(page.getByText("Notification template updated")).toBeVisible();

    await page.reload();
    await definition.click();
    await expect(subject).toHaveText("Your personal code");

    await page.goto(path + "/staff");
    await expect(page.getByText("No recipients")).toBeVisible();
  },
);
