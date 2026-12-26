import {
  failOperation,
  observeGraphql,
  openAdmin,
  openWorkspace,
  row,
  rowAction,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { query } from "../../../../fixtures/database.js";
import { membership } from "../../../../fixtures/membership.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: "UI-mbad",
    aspect: "error",
    title: "the window of a new member explains who cannot be added",
  },
  async ({ page, request, endpoints }) => {
    const member = await recipientAccount(request, endpoints);
    const { account } = await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    const dialog = page.getByRole("dialog");
    const email = dialog.locator('input[name="email"]');
    const submit = dialog.getByTestId("submit-workspace-invite-member-form-button");
    const open = page.getByRole("button", { name: "Add member" });
    await open.click();
    await submit.click();
    await expect(dialog.getByText("Email is required")).toBeVisible();
    for (const [value, message] of [
      ["not-an-address", "Invalid email address"],
      ["nobody@example.test", "Joining requires an active account with a verified email address"],
      [account.email, "Users cannot invite themselves"],
    ]) {
      await email.fill(value);
      await submit.click();
      await expect(dialog.getByText(message)).toBeVisible();
    }
    await email.fill(member.email);
    await submit.click();
    await expect(page.getByText(`Member ${member.email} added successfully`)).toBeVisible();
    await expect(page.getByText("2 members")).toBeVisible();
    // The same invitation sent again within a minute returns its first result, so choose another role.
    await open.click();
    await email.fill(member.email);
    await dialog.getByRole("radio", { name: /^Member/ }).click();
    await submit.click();
    await expect(dialog.getByText("User is already a member of this organization")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-mbrl",
    aspect: "happy-path",
    title: "a member gets a role back after it was revoked, and the owner cannot be changed",
  },
  async ({ page, request, endpoints }) => {
    const group = await membership(request, endpoints);
    const member = await recipientAccount(request, endpoints);
    await group.invite(member.email, "org", "member");
    await openAdmin(page, group.owner.account, "/workspace/" + group.owner.project.name);
    const owner = row(page, group.owner.user.email);
    await expect(owner).toContainText("Owner");
    await expect(owner.getByRole("button", { name: /^Actions for/ })).toBeDisabled();

    const added = row(page, member.email);
    await rowAction(page, added, "Revoke organization role");
    await expect(page.getByText("Member role updated")).toBeVisible();
    await expect(added).toContainText("—");
    const menu = added.getByRole("button", { name: /^Actions for/ });
    await menu.click();
    await expect(page.getByRole("menuitem", { name: "Revoke organization role" })).toBeDisabled();
    await page.getByRole("menuitem", { name: "Change Role" }).hover();
    await page.getByRole("menuitem", { name: "Member", exact: true }).click();
    await expect(added).toContainText("Member");
    await rowAction(page, added, "Remove from Team");
    await expect(page.getByText("Member removed")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-mbsf",
    aspect: "auth-forbidden",
    title: "an administrator cannot change the own access, and a member cannot change anything",
  },
  async ({ page, request, endpoints, browser }) => {
    const group = await membership(request, endpoints);
    const admin = await recipientAccount(request, endpoints);
    const member = await recipientAccount(request, endpoints);
    await group.invite(admin.email, "org", "admin");
    await group.invite(member.email, "org", "member");
    const path = "/workspace/" + group.owner.project.name;
    await openAdmin(page, admin, path);
    await rowAction(page, row(page, admin.email), "Remove from Team");
    await expect(
      page.getByText("Users cannot change their own membership or access"),
    ).toBeVisible();
    await expect(row(page, admin.email)).toBeVisible();

    const context = observeGraphql(await browser.newContext());
    try {
      const other = await context.newPage();
      await openAdmin(other, member, path);
      await expect(row(other, member.email)).toBeVisible();
      await expect(other.getByRole("button", { name: "Send proposal" })).toHaveCount(0);
      await expect(other.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
      await expect(other.getByText("Organization history")).toHaveCount(0);
      await other.getByTestId("projects-create-button").click();
      const dialog = other.getByRole("dialog");
      await dialog.locator('input[name="displayName"]').fill("Refused shop");
      await dialog.getByRole("button", { name: "Create", exact: true }).click();
      await expect(dialog.getByText(/Access denied|do not have permission/)).toBeVisible();
    } finally {
      await context.close();
    }
  },
);

zaytraTest(
  {
    ui: "UI-mbpg",
    aspect: "recovery",
    title: "a long member list has pages and can be loaded again after a failure",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const added = await query(
      endpoints.databases.business,
      `with source as (select * from iam.auth_user where email=(
         select u.email from iam.auth_user u join iam.organization_member m on m.user_id=u.id
         join iam.organization o on o.id=m.organization_id where o.name=$1 limit 1)),
       copies as (
         insert into iam.auth_user
         select (jsonb_populate_record(null::iam.auth_user, to_jsonb(s) || jsonb_build_object(
           'id', gen_random_uuid(), 'email', 'bulk-' || n || '-' || $1 || '@example.test'))).*
         from source s, generate_series(1,60) n returning id, realm_id),
       people as (
         insert into iam.platform_user (id,realm_id,first_name,last_name)
         select id, realm_id, 'Bulk', 'Member' from copies returning id)
       insert into iam.organization_member (organization_id,user_id)
       select o.id, p.id from iam.organization o, people p where o.name=$1 returning user_id`,
      [organization],
    );
    expect(added).toHaveLength(60);
    const restore = await failOperation(page, "OrganizationMembers");
    await row(page, organization).click();
    await expect(page.getByTestId("organization-members-error")).toBeVisible();
    await restore();
    await page.reload();
    await expect(page.getByText("61 members")).toBeVisible();
    const members = page.getByRole("table", { name: "Team Members" }).locator("tbody tr");
    const next = page.getByRole("button", { name: "Next", exact: true });
    const previous = page.getByRole("button", { name: "Previous", exact: true });
    await expect(members).toHaveCount(50);
    await expect(previous).toBeDisabled();
    await next.click();
    await expect(members).toHaveCount(11);
    await expect(next).toBeDisabled();
    await previous.click();
    await expect(members).toHaveCount(50);
  },
);
