import { randomUUID } from "node:crypto";
import {
  adminOrigin,
  confirmAction,
  openWorkspace,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    sc: ["SC-oc11", "SC-od11"],
    ui: ["UI-orgc", "UI-orge", "UI-orgd"],
    aspect: "happy-path",
    title: "the owner creates, edits and deletes an organization",
  },
  async ({ page, request, endpoints }) => {
    await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const handle = "browser-" + randomUUID();
    const dialog = page.getByRole("dialog");

    await page.getByTestId("data-layout-create-button").click();
    const create = dialog.getByTestId("submit-workspace-create-organization-form-button");
    await create.click();
    await expect(dialog.getByText("Organization name is required")).toBeVisible();
    await dialog.locator('input[name="displayName"]').fill("Browser studio");
    await dialog.locator('input[name="name"]').fill(handle);
    await create.click();
    // The new organization opens at once.
    await expect(page).toHaveURL(adminOrigin + "/workspace/" + handle);
    await expect(page.getByRole("heading", { name: "Browser studio" })).toBeVisible();

    await page.getByRole("button", { name: "Edit", exact: true }).last().click();
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    await expect(save).toBeDisabled();
    await dialog.getByLabel(/^Display Name/).fill("");
    await save.click();
    await expect(dialog.getByText("Display name is required")).toBeVisible();
    await dialog.getByLabel(/^Display Name/).fill("Renamed studio");
    await save.click();
    await expect(page.getByRole("heading", { name: "Renamed studio" })).toBeVisible();

    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const remove = dialog.getByRole("button", { name: "Delete", exact: true });
    await expect(remove).toBeDisabled();
    await dialog.getByRole("textbox").fill(handle);
    await remove.click();
    await expect(page).toHaveURL(adminOrigin + "/workspace");
    await expect(row(page, handle)).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: ["UI-prjc", "UI-prjs", "UI-dlgs"],
    aspect: "happy-path",
    title: "the owner creates, renames and deletes a project",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    const dialog = page.getByRole("dialog");

    // A window that is still closing does not block the next one.
    await page.getByRole("button", { name: "Create role" }).click();
    await expect(dialog.getByText("Create New Role")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByTestId("projects-create-button").click();
    await expect(dialog.getByText("Create Project")).toBeVisible();

    const handle = "browser-" + randomUUID().slice(0, 8);
    await dialog.getByLabel(/^Name/).fill("Browser shop");
    await dialog.getByLabel(/^Handle/).fill(handle);
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByText('Project "Browser shop" created successfully')).toBeVisible();
    await row(page, "Browser shop").click();
    await expect(page).toHaveURL(
      `${adminOrigin}/${organization}/${handle}/system/settings/general`,
    );

    const identity = page.getByTestId("project-identity-card");
    await identity.getByRole("button", { name: "Edit" }).click();
    await dialog.locator('input[name="displayName"]').fill("Renamed shop");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(identity.getByText("Renamed shop")).toBeVisible();

    await page
      .getByTestId("project-danger-zone-card")
      .getByRole("button", { name: "Delete project" })
      .click();
    await confirmAction(page, "Delete project", handle);
    await expect(page).toHaveURL(adminOrigin + "/workspace");
  },
);

zaytraTest(
  {
    ui: ["UI-n404", "UI-orgn"],
    aspect: "error",
    title: "an unknown address and an unknown organization have their own pages",
  },
  async ({ page, request, endpoints }) => {
    const { projectPath } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    await page.goto(adminOrigin + projectPath + "/unknown/page");
    await expect(page.getByText("Not Found", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Go Back" })).toBeVisible();
    await page.goto(adminOrigin + "/workspace/unknown-" + randomUUID());
    await expect(page.getByText("Organization not found")).toBeVisible();
  },
);
