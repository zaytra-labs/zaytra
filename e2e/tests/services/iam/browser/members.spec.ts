import {
  adminOrigin,
  confirmAction,
  openAdmin,
  openWorkspace,
  row,
  rowAction,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { membership } from "../../../../fixtures/membership.js";
import { proposeTo, recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: ["UI-mbrs", "UI-role"],
    aspect: "happy-path",
    title: "the owner manages custom roles and the members of an organization",
  },
  async ({ page, request, endpoints }) => {
    const member = await recipientAccount(request, endpoints);
    await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    const dialog = page.getByRole("dialog");

    await page.getByRole("button", { name: "Create role" }).click();
    const submit = dialog.getByTestId("submit-workspace-role-form-button");
    await submit.click();
    await expect(dialog.getByText("Display name is required")).toBeVisible();
    await expect(dialog.getByText("Description is required")).toBeVisible();
    await dialog.locator('input[name="displayName"]').fill("Reviewer");
    await dialog.locator('input[name="name"]').fill("reviewer");
    await dialog.locator('textarea[name="description"]').fill("Reads everything");
    await dialog.getByRole("radio", { name: /^Viewer/ }).click();
    await submit.click();
    const role = row(page, "Reads everything");
    await expect(role).toBeVisible();
    await rowAction(page, role, "Edit");
    await dialog.locator('textarea[name="description"]').fill("Reviews content");
    await submit.click();
    const edited = row(page, "Reviews content");
    await expect(edited).toBeVisible();

    await page.getByRole("button", { name: "Add member" }).click();
    await dialog.locator('input[name="email"]').fill(member.email);
    await dialog.getByRole("radio", { name: /^Member/ }).click();
    await dialog.getByTestId("submit-workspace-invite-member-form-button").click();
    const added = row(page, member.email);
    await expect(added).toContainText("Member");

    await added.getByRole("button", { name: /^Actions for/ }).click();
    await page.getByRole("menuitem", { name: "Change Role" }).hover();
    await page.getByRole("menuitem", { name: "Administrator" }).click();
    await expect(added).toContainText("Administrator");
    await rowAction(page, added, "Revoke organization role");
    await expect(added).not.toContainText("Administrator");
    await rowAction(page, added, "Remove from Team");
    await expect(added).toHaveCount(0);

    await rowAction(page, edited, "Delete");
    await confirmAction(page, "Delete");
    await expect(edited).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: "UI-ownr",
    aspect: "auth-forbidden",
    title: "only the owner can delete an organization, and ownership moves by acceptance",
  },
  async ({ page, request, endpoints }) => {
    const group = await membership(request, endpoints);
    const recipient = await recipientAccount(request, endpoints);
    await proposeTo(request, endpoints, group, recipient);
    const path = "/workspace/" + group.owner.project.name;
    // The sign-in is fresh, so the offer can be accepted without another one.
    await openAdmin(page, recipient, path);
    const remove = page.getByRole("button", { name: "Delete", exact: true });
    await expect(page.getByRole("button", { name: "Accept ownership" })).toBeVisible();
    await expect(remove).toHaveCount(0);
    await page.getByRole("button", { name: "Accept ownership" }).click();
    await expect(page.getByText("Ownership accepted.")).toBeVisible();
    await expect(row(page, recipient.email)).toContainText("Owner");
    await expect(remove).toBeEnabled();
  },
);

zaytraTest(
  {
    ui: "UI-deny",
    aspect: "auth-forbidden",
    title: "a member without access to project content sees the reason",
  },
  async ({ page, request, endpoints }) => {
    const group = await membership(request, endpoints);
    const member = await recipientAccount(request, endpoints);
    await group.invite(member.email, "org", "admin");
    await openAdmin(page, member, "/workspace");
    const { name } = group.owner.project;
    await page.goto(`${adminOrigin}/${name}/${name}/files`);
    await expect(page.getByText("You do not have permission for this action.")).toBeVisible();
  },
);
