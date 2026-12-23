import {
  openWorkspace,
  row,
  rowAction,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: "UI-rlvw",
    aspect: "auth-forbidden",
    title: "a system role can be read but not changed",
  },
  async ({ page, request, endpoints }) => {
    await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    const role = row(page, "Basic organization member with read-only access");
    await expect(role).toContainText("System Role");
    await expect(role).toContainText("View");
    await rowAction(page, role, "View");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("View Role: Member")).toBeVisible();
    await expect(
      dialog.getByText("This is a system-defined role and cannot be modified."),
    ).toBeVisible();
    for (const control of await dialog.getByRole("textbox").all()) {
      await expect(control).toBeDisabled();
    }
    await expect(dialog.getByRole("checkbox").first()).toBeDisabled();
    await expect(dialog.getByTestId("submit-workspace-role-form-button")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close modal" }).click();
    await expect(dialog).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: "UI-rlvl",
    aspect: "error",
    title: "the role window checks the names and at least one permission",
  },
  async ({ page, request, endpoints }) => {
    await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    const dialog = page.getByRole("dialog");
    const name = dialog.locator('input[name="displayName"]');
    const identifier = dialog.locator('input[name="name"]');
    const submit = dialog.getByTestId("submit-workspace-role-form-button");
    await page.getByRole("button", { name: "Create role" }).click();
    await name.fill("A");
    await expect(identifier).toHaveValue("a");
    await dialog.locator('textarea[name="description"]').fill("Checked role");
    await submit.click();
    await expect(dialog.getByText("Display name must be at least 2 characters")).toBeVisible();
    await expect(dialog.getByText("Identifier must be at least 2 characters")).toBeVisible();
    await name.fill("a".repeat(51));
    await submit.click();
    await expect(dialog.getByText("Display name must be less than 50 characters")).toBeVisible();
    await name.fill("Checked");
    await identifier.fill("");
    await submit.click();
    await expect(dialog.getByText("Role identifier is required")).toBeVisible();
    await identifier.fill("admin");
    await submit.click();
    await expect(dialog.getByText("Reserved system role name")).toBeVisible();
    await identifier.fill("checked");

    // A level includes the lower ones, and an individual setup is reported as "Custom".
    const members = dialog.getByTestId("permission-org.members");
    const level = (label: string) => members.getByRole("checkbox", { name: `Members: ${label}` });
    await dialog.getByRole("radio", { name: /^Administrator/ }).click();
    await expect(level("Admin")).toBeChecked();
    await level("Edit").click();
    await expect(level("View")).toBeChecked();
    await expect(level("Admin")).not.toBeChecked();
    await expect(dialog.getByRole("radio", { name: /^Custom/ })).toBeChecked();
    await dialog.getByRole("radio", { name: /^Viewer/ }).click();
    for (const checked of await dialog.getByRole("checkbox", { name: /: View$/ }).all()) {
      await checked.click();
    }
    await submit.click();
    await expect(dialog.getByText("At least one permission is required")).toBeVisible();
    await level("View").click();
    await submit.click();
    await expect(page.getByText('Role "Checked" created successfully')).toBeVisible();

    await page.getByRole("button", { name: "Create role" }).click();
    await name.fill("Checked");
    await dialog.locator('textarea[name="description"]').fill("Second role");
    await submit.click();
    await expect(dialog.getByText("Role already exists")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-rldl",
    aspect: "happy-path",
    title: "the deletion of an assigned role can be cancelled and takes the role from the member",
  },
  async ({ page, request, endpoints }) => {
    const member = await recipientAccount(request, endpoints);
    await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    const dialog = page.getByRole("dialog");
    await page.getByRole("button", { name: "Create role" }).click();
    await dialog.locator('input[name="displayName"]').fill("Temporary");
    await dialog.locator('textarea[name="description"]').fill("Short lived");
    await dialog.getByTestId("submit-workspace-role-form-button").click();
    const role = row(page, "Short lived");
    await expect(role).toBeVisible();

    await page.getByRole("button", { name: "Add member" }).click();
    await dialog.locator('input[name="email"]').fill(member.email);
    await dialog.getByRole("radio", { name: /^Temporary/ }).click();
    await dialog.getByTestId("submit-workspace-invite-member-form-button").click();
    await expect(row(page, member.email)).toContainText("Temporary");

    await role.click();
    await expect(dialog.getByText("Edit Role: Temporary")).toBeVisible();
    await expect(dialog.locator('input[name="name"]')).toBeDisabled();
    await dialog.locator('input[name="displayName"]').fill("Seasonal");
    await dialog.getByTestId("submit-workspace-role-form-button").click();
    await expect(page.getByText('Role "Seasonal" updated successfully')).toBeVisible();

    const confirm = page.getByRole("alertdialog");
    await rowAction(page, role, "Delete");
    await expect(
      confirm.getByText(
        'Are you sure you want to delete the role "Seasonal"? This action cannot be undone.',
      ),
    ).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(role).toBeVisible();
    await rowAction(page, role, "Delete");
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("Role deleted")).toBeVisible();
    await expect(role).toHaveCount(0);
    await expect(row(page, member.email)).toContainText("—");
  },
);
