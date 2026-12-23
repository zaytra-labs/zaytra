import { randomUUID } from "node:crypto";
import {
  adminOrigin,
  failOperation,
  openWorkspace,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { query } from "../../../../fixtures/database.js";
import { memberSession } from "../../../../fixtures/membership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const invalidHandle =
  "Use 3 to 63 lowercase letters or digits, separated by single hyphens if needed.";

zaytraTest(
  {
    ui: "UI-prjl",
    aspect: "happy-path",
    title: "active and inactive projects have their own lists",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    const project = page.getByRole("table", { name: "Projects" }).getByText(organization);
    const active = page.getByRole("tab", { name: "Active", exact: true });
    const inactive = page.getByRole("tab", { name: "Inactive", exact: true });
    await expect(project).toBeVisible();
    await inactive.click();
    await expect(page.getByText("No projects found")).toBeVisible();

    const changed = await query(
      endpoints.databases.business,
      "update iam.project set status='inactive' where name=$1 returning id",
      [organization],
    );
    expect(changed).toHaveLength(1);
    await page.reload();
    await expect(page.getByText("No projects found")).toBeVisible();
    await inactive.click();
    await expect(project).toBeVisible();
    await active.click();

    const restore = await failOperation(page, "Projects");
    await page.reload();
    const retry = page.getByRole("button", { name: "Retry" });
    await expect(retry).toBeVisible();
    await restore();
    await retry.click();
    await expect(page.getByText("No projects found")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-prjv",
    aspect: "error",
    title: "the window of a new project explains every refusal up to the project limit",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    const dialog = page.getByRole("dialog");
    const name = dialog.locator('input[name="displayName"]');
    const handle = dialog.locator('input[name="name"]');
    const create = dialog.getByRole("button", { name: "Create", exact: true });
    const open = page.getByTestId("projects-create-button");
    await open.click();
    await create.click();
    await expect(dialog.getByText("Name is required")).toBeVisible();
    await name.fill("My Shop");
    await expect(handle).toHaveValue("my-shop");
    await handle.fill("ab");
    await create.click();
    await expect(dialog.getByText(invalidHandle)).toBeVisible();
    await handle.fill(organization);
    await create.click();
    await expect(dialog.getByText("A project with this name already exists")).toBeVisible();

    const add = async () => {
      const value = "shop-" + randomUUID().slice(0, 8);
      await name.fill("Shop " + value);
      await handle.fill(value);
      await create.click();
      return value;
    };
    // The organization already has one project of the five that the limit allows.
    for (let count = 1; count < 5; count++) {
      await expect(row(page, await add())).toBeVisible();
      await open.click();
    }
    await add();
    await expect(dialog.getByText("Project capacity unavailable")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-prjg",
    aspect: "happy-path",
    title: "the project settings move the project to another handle and guard the deletion",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace(
      { page, request, endpoints },
      (names) => `/${names.organization}/${names.project}/system/settings/general`,
    );
    const { project: taken } = await memberSession(request, endpoints);
    const identity = page.getByTestId("project-identity-card");
    await expect(identity.getByText("Active", { exact: true })).toBeVisible();
    await identity.getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog");
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    await dialog.locator('input[name="displayName"]').fill("");
    await dialog.locator('input[name="name"]').fill("-bad-");
    await save.click();
    await expect(dialog.getByText("Name is required")).toBeVisible();
    await dialog.locator('input[name="displayName"]').fill("Moved shop");
    await dialog.locator('input[name="name"]').fill(taken.name);
    await save.click();
    await expect(dialog.getByText("A project with this name already exists")).toBeVisible();
    const handle = "moved-" + randomUUID().slice(0, 8);
    await dialog.locator('input[name="name"]').fill(handle);
    await save.click();
    await expect(page).toHaveURL(
      `${adminOrigin}/${organization}/${handle}/system/settings/general`,
    );
    await expect(identity.getByText("Moved shop")).toBeVisible();

    await page.getByRole("button", { name: "Delete project" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm.getByText("Request project deletion")).toBeVisible();
    await expect(confirm.getByText(/ends immediately\. Contact an operator/)).toBeVisible();
    const remove = confirm.getByRole("button", { name: "Delete project" });
    await confirm.getByRole("textbox").fill(handle + "x");
    await expect(remove).toBeDisabled();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toBeHidden();

    const restore = await failOperation(page, "DeleteProject");
    await page.getByRole("button", { name: "Delete project" }).click();
    await confirm.getByRole("textbox").fill(handle);
    await remove.click();
    await expect(page.getByTestId("project-delete-error")).toBeVisible();
    await restore();
    await remove.click();
    await expect(page.getByText("Project scheduled for deletion")).toBeVisible();
    await expect(page).toHaveURL(adminOrigin + "/workspace");
  },
);

zaytraTest(
  {
    ui: "UI-prje",
    aspect: "recovery",
    title: "project settings that did not load can be loaded again",
  },
  async ({ page, request, endpoints }) => {
    const { projectPath } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const restore = await failOperation(page, "GeneralSettings");
    await page.goto(adminOrigin + projectPath + "/system/settings/general");
    const error = page.getByTestId("general-settings-error");
    await expect(error).toContainText("Unable to load general settings");
    await restore();
    await error.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByTestId("project-identity-card")).toBeVisible();
  },
);
