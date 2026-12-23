import {
  adminOrigin,
  confirmAction,
  enrollFactor,
  field,
  mailed,
  observeGraphql,
  openAdmin,
  openOps,
  opsOrigin,
  refusedOpsSignIn,
  row,
  signIn,
  useAdminBrowser,
  uuidPattern,
  withMailbox,
} from "../../../../fixtures/admin-browser.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";
import { finishedWorkflows } from "../../../../fixtures/workflows.js";

useAdminBrowser();

zaytraTest(
  {
    sc: "SC-op62",
    ui: ["UI-oopr", "UI-oacc"],
    surfaces: [
      "ops:Query.operators",
      "ops:Mutation.inviteOperator",
      "ops:Mutation.cancelOperatorInvitation",
      "ops:Mutation.revokeOperator",
    ],
    workflows: ["iam.operatorCommand", "iam.operatorInvitationAccept"],
    aspect: "happy-path",
    title: "an Owner invites an operator, who accepts, works with a limited role and is revoked",
  },
  async ({ page, request, endpoints, browser }) => {
    const owner = await recipientAccount(request, endpoints);
    const invitee = await recipientAccount(request, endpoints);
    await withMailbox(async (mailbox) => {
      await openOps(page, endpoints.databases.business, owner, "Owner", "/operators");
      const dialog = page.getByRole("dialog");
      const invite = async (role: string) => {
        await page.getByRole("button", { name: "Invite operator" }).click();
        await dialog.getByLabel(/^User ID/).fill(invitee.user.id);
        await dialog.getByRole("combobox").first().click();
        await page.getByRole("option", { name: role }).click();
        await dialog.getByLabel(/^Purpose/).fill("Browser test");
        await dialog.getByRole("button", { name: "Send invitation" }).click();
        await expect(dialog).toBeHidden();
      };
      await invite("Auditor");
      await page.getByLabel("User ID", { exact: true }).first().fill(invitee.user.id);
      await page.getByRole("button", { name: "Cancel invitation" }).click();
      await expect(page.getByText("Invitation cancelled")).toBeVisible();
      const sent = mailbox.mail.length;
      await invite("Support");
      await expect.poll(() => mailbox.mail.length, { timeout: 20000 }).toBeGreaterThan(sent);
      const code = await mailed(mailbox, invitee.email, uuidPattern);

      const context = observeGraphql(await browser.newContext());
      try {
        const support = await context.newPage();
        await openAdmin(support, invitee, "/profile");
        await support.getByTestId("profile-actions-button").click();
        await support.getByRole("menuitem", { name: "Accept operator invitation" }).click();
        await support.getByPlaceholder("Invitation code from your email").fill(code);
        await confirmAction(support, "Confirm");
        await expect(
          support.getByText("Invitation accepted. Sign in to Operations."),
        ).toBeVisible();

        await support.goto(opsOrigin + "/sign-in?returnUrl=%2Forganizations");
        await signIn(support, invitee);
        await expect(support.getByRole("heading", { name: "Organizations" })).toBeVisible();
        await expect(support.getByRole("button", { name: "Invite owner" })).toHaveCount(0);
        await support.goto(opsOrigin + "/operators");
        await expect(
          support.getByText("Only an Owner sees and manages the operator list."),
        ).toBeVisible();

        await page.reload();
        const operator = row(page, invitee.user.id);
        await expect(operator).toContainText("Support");
        // The Owner's ID is also in the operator's row, as the person who approved the access.
        await expect(operator).toContainText("Browser test");
        await expect(operator).toContainText(owner.user.id);
        await expect(row(page, "You cannot revoke yourself")).toContainText(owner.user.id);
        await operator.getByRole("button", { name: "Revoke" }).click();
        await confirmAction(page, "Revoke access");
        await expect(operator).toHaveCount(0);
        await support.goto(opsOrigin + "/organizations");
        await expect(support.getByRole("button", { name: "Set hold" })).toHaveCount(0);
        await expect(support.getByPlaceholder("Search handle, name or owner ID")).toHaveCount(0);
        const { zaytra_dbos: history } = endpoints.databases;
        await finishedWorkflows(history, { userId: owner.user.id }, "iam.operatorCommand");
        await finishedWorkflows(
          history,
          { userId: invitee.user.id },
          "iam.operatorInvitationAccept",
        );
      } finally {
        await context.close();
      }
    });
  },
);

zaytraTest(
  {
    ui: "UI-oblk",
    surface: "ops:Mutation.setPlatformUserBlocked",
    aspect: "happy-path",
    title: "an operator blocks a platform user, who cannot sign in until the block is removed",
  },
  async ({ page, request, endpoints, browser }) => {
    const owner = await recipientAccount(request, endpoints);
    const target = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, owner, "Owner", "/operators");
    const user = page.getByLabel("User ID", { exact: true }).last();
    const block = page.getByRole("button", { name: "Block user" });
    await user.fill(owner.user.id);
    await expect(block).toBeDisabled();
    await user.fill(target.user.id);
    await block.click();
    await confirmAction(page, "Block user");
    await expect(page.getByText("User blocked")).toBeVisible();

    const context = observeGraphql(await browser.newContext());
    try {
      const blocked = await context.newPage();
      await blocked.goto(adminOrigin + "/sign-in");
      await field(blocked, "emailAddress").fill(target.email);
      await field(blocked, "emailAddress").press("Enter");
      await field(blocked, "password").fill(target.password);
      await field(blocked, "password").press("Enter");
      await expect(blocked.locator('[data-zaytra-element="alert"]')).toBeVisible();
      await user.fill(target.user.id);
      await page.getByRole("button", { name: "Unblock" }).click();
      await expect(page.getByText("User unblocked")).toBeVisible();
      await blocked.goto(adminOrigin + "/sign-in");
      await signIn(blocked, target);
      await expect(blocked.getByTestId("complete-profile-first-name-input")).toBeVisible();
    } finally {
      await context.close();
    }
  },
);

zaytraTest(
  {
    ui: "UI-oden",
    aspect: "auth-forbidden",
    title: "an account without an operator role cannot use Ops",
  },
  async ({ page, request, endpoints }) => {
    const account = await recipientAccount(request, endpoints);
    await refusedOpsSignIn(page, account);
  },
);

zaytraTest(
  {
    sc: ["SC-f8op", "SC-f8rq", "SC-f8ui"],
    ui: "UI-omfa",
    aspect: "happy-path",
    title: "an Owner requires two-factor authentication and enrolls at the next Ops sign-in",
  },
  async ({ page, request, endpoints }) => {
    const owner = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, owner, "Owner", "/settings");
    await page.getByRole("checkbox", { name: /^Require MFA/ }).click();
    await page.getByRole("button", { name: "Save settings" }).click();

    // The requirement ends password-only sessions, so the page itself returns to the sign-in. The
    // next sign-in shows the setup once.
    await expect(field(page, "emailAddress")).toBeVisible({ timeout: 30000 });
    await enrollFactor(page, owner);
    await expect(page.getByRole("heading", { name: "Instance settings" })).toBeVisible();
  },
);
