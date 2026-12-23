import {
  asOperator,
  assignOperator,
  failOperation,
  openOps,
  opsOrigin,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { query } from "../../../../fixtures/database.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: "UI-opcp",
    surfaces: ["ops:Query.currentOperator", "ops:Query.operatorExtensions"],
    aspect: "auth-forbidden",
    title: "every operator reads the own capabilities and gets only the allowed controls",
  },
  async ({ browser, request, endpoints }) => {
    for (const [role, capabilities, controls] of [
      ["Owner", 21, ["Invite operator", "Cancel invitation", "Block user"]],
      ["Admin", 17, ["Block user"]],
      ["Support", 6, []],
      ["Auditor", 5, []],
    ] as const) {
      await asOperator({ browser, request, endpoints }, role, async (page) => {
        await page.goto(opsOrigin + "/operators");
        await expect(page.getByText(capabilities + " capabilities")).toBeVisible();
        for (const name of ["Invite operator", "Cancel invitation", "Block user"] as const) {
          await expect(page.getByRole("button", { name })).toHaveCount(
            (controls as readonly string[]).includes(name) ? 1 : 0,
          );
        }
        await expect(
          page.getByText("Only an Owner sees and manages the operator list."),
        ).toHaveCount(role === "Owner" ? 0 : 1);
        // The matrix of the built-in roles is the same for everyone.
        await expect(row(page, "operators:manage").getByLabel("Granted")).toHaveCount(1);
      });
    }
  },
);

zaytraTest(
  {
    ui: "UI-opiv",
    aspect: "error",
    title: "an operator invitation is checked before it is sent and when IAM refuses it",
  },
  async ({ page, request, endpoints }) => {
    const owner = await recipientAccount(request, endpoints);
    const invitee = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, owner, "Owner", "/operators");
    const cancel = page.getByRole("button", { name: "Cancel invitation" });
    const pending = page.getByLabel("User ID", { exact: true }).first();
    await expect(cancel).toBeDisabled();
    await pending.fill(invitee.user.id);
    await cancel.click();
    await expect(page.getByText(/^IAM did not apply the change\./)).toBeVisible();

    await page.getByRole("button", { name: "Invite operator" }).click();
    const dialog = page.getByRole("dialog");
    const user = dialog.getByLabel(/^User ID/);
    const purpose = dialog.getByLabel(/^Purpose/);
    const send = dialog.getByRole("button", { name: "Send invitation" });
    const choose = async (index: number, option: string) => {
      await dialog.getByRole("combobox").nth(index).click();
      await page.getByRole("option", { name: option }).click();
    };
    await send.click();
    await expect(dialog.getByText("Enter a user ID")).toBeVisible();
    await expect(dialog.getByText("Enter a purpose")).toBeVisible();
    await user.fill(owner.user.id);
    await purpose.fill("Asked by a@example.test");
    await choose(1, "Permanent");
    await send.click();
    await expect(dialog.getByText("You cannot invite yourself")).toBeVisible();
    await expect(dialog.getByText("Use one line without email addresses")).toBeVisible();

    await user.fill("unknown-user");
    await purpose.fill("Ticket 7");
    await send.click();
    await expect(dialog.getByText("Only an Owner can have permanent access")).toBeVisible();
    await choose(0, "Owner");
    await send.click();
    await expect(dialog.getByTestId("form-error-transport")).toBeVisible();
    await user.fill(invitee.user.id);
    await send.click();
    await expect(page.getByText("Invitation sent")).toBeVisible();
    await pending.fill(invitee.user.id);
    await cancel.click();
    await expect(page.getByText("Invitation cancelled")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-opex",
    aspect: "error",
    title: "the operator list marks the own and the expired access and asks before a revocation",
  },
  async ({ page, request, endpoints }) => {
    const database = endpoints.databases.business;
    const owner = await recipientAccount(request, endpoints);
    const expired = await recipientAccount(request, endpoints);
    await assignOperator(database, expired.email, "Support");
    await query(
      database,
      `update iam.operator_assignment set expires_at=now()-interval '1 hour'
       where user_id=(select id from iam.auth_user where email=$1)`,
      [expired.email],
    );
    await openOps(page, database, owner, "Owner", "/operators");
    await expect(row(page, "You cannot revoke yourself")).toContainText("You");
    await expect(row(page, "You cannot revoke yourself")).toContainText("Permanent");
    const target = row(page, expired.user.id);
    await expect(target).toContainText("Expired");
    await target.getByRole("button", { name: "Revoke" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm.getByText("The last Owner cannot be revoked.")).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(target).toBeVisible();

    const restore = await failOperation(page, "Operators");
    await page.reload();
    await expect(page.getByTestId("error-state")).toBeVisible();
    await restore();
    await page.getByTestId("error-state-retry").click();
    await expect(target).toBeVisible();
  },
);
