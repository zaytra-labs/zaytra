import {
  adminOrigin,
  confirmAction,
  openWorkspace,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";
import { finishedWorkflows } from "../../../../fixtures/workflows.js";

useAdminBrowser();

zaytraTest(
  {
    ui: ["UI-apps", "UI-aplc"],
    surfaces: ["Mutation.appInstallationCreate", "Mutation.appInstallationDelete"],
    workflows: [
      "apps.appInstallationDelete",
      "apps.appInstallationLifecycle",
      "apps.zaytra-smtp.uninstall",
    ],
    aspect: "happy-path",
    title: "a user installs, suspends, resumes and uninstalls an app",
  },
  async ({ page, request, endpoints }) => {
    const { projectPath, organizationId } = await openWorkspace(
      { page, request, endpoints },
      () => "/workspace",
    );
    await page.goto(adminOrigin + projectPath + "/system/settings/apps");
    // The open app window hides the list behind it from assistive technology.
    const app = page.getByRole("row", { includeHidden: true }).filter({ hasText: "Mailer" });
    await app.click();
    const dialog = page.getByRole("dialog");
    const act = async (action: string, confirmation: string, next: string) => {
      await dialog.getByRole("button", { name: action, exact: true }).click();
      await confirmAction(page, confirmation);
      await expect(dialog.getByRole("button", { name: next, exact: true })).toBeVisible({
        timeout: 30000,
      });
    };
    await act("Install app", "Install app", "Suspend");
    await expect(app).not.toContainText("Available");
    await dialog.getByRole("button", { name: "Technical details" }).click();
    await expect(dialog.getByText("Installation ID:")).toBeVisible();
    await act("Suspend", "Suspend app", "Resume");
    await dialog.getByRole("button", { name: "Resume", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Suspend", exact: true })).toBeVisible({
      timeout: 30000,
    });
    await act("Uninstall", "Uninstall app", "Install app");
    await expect(app).toContainText("Available");
    await finishedWorkflows(
      endpoints.databases.zaytra_dbos,
      { organizationId },
      "apps.appInstallationDelete",
      "apps.appInstallationLifecycle",
      "apps.zaytra-smtp.uninstall",
    );
  },
);
