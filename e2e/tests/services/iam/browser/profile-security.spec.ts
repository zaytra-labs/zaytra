import { randomBytes, randomUUID } from "node:crypto";
import {
  adminOrigin,
  assignOperator,
  completeProfile,
  enterEmail,
  failAuth,
  mailed,
  openAdmin,
  otpPattern,
  row,
  signIn,
  useAdminBrowser,
  withMailbox,
} from "../../../../fixtures/admin-browser.js";
import { query } from "../../../../fixtures/database.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { platformOAuth } from "../../../../fixtures/platform-oauth.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const incorrect = "The email, password or code is incorrect.";
const newPassword = () => randomBytes(24).toString("base64url");
const newEmail = () => "changed-" + randomUUID() + "@example.test";

zaytraTest(
  {
    ui: "UI-pfem",
    aspect: "error",
    title: "the email window explains every refusal, and a new address is unverified",
  },
  async ({ page, request, endpoints }) => {
    const other = await platformOAuth(request, endpoints.iam);
    await other.register();
    const account = await recipientAccount(request, endpoints);
    await openAdmin(page, account, "/profile");
    await expect(page.getByText("Verified", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Change email" }).click();
    const dialog = page.getByRole("dialog");
    const email = dialog.locator('input[name="newEmail"]');
    const password = dialog.locator('input[name="currentPassword"]');
    const save = dialog.getByTestId("submit-profile-change-email-form-button");
    await expect(dialog.getByText(account.email)).toBeVisible();
    await save.click();
    await expect(dialog.getByText("Email is required")).toBeVisible();
    await expect(dialog.getByText("Current password is required")).toBeVisible();
    await password.fill(account.password);
    await email.fill("not-an-address");
    await save.click();
    await expect(dialog.getByText("Invalid email address")).toBeVisible();
    await email.fill(account.email);
    await save.click();
    await expect(dialog.getByText("New email must be different")).toBeVisible();
    await email.fill(other.email);
    await save.click();
    await expect(dialog.getByText("This email address is already in use.")).toBeVisible();
    const address = newEmail();
    await email.fill(address);
    await password.fill(account.password + "x");
    await save.click();
    await expect(dialog.getByText(incorrect)).toBeVisible();
    await password.fill(account.password);
    await save.click();
    await expect(page.getByText("Your email address has been changed.")).toBeVisible();
    await expect(page.getByText(address, { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Unverified", { exact: true })).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-pfcf",
    aspect: "auth-forbidden",
    title: "an operator confirms a new address from its inbox and can cancel the change",
  },
  async ({ page, request, endpoints }) => {
    const account = await recipientAccount(request, endpoints);
    await assignOperator(endpoints.databases.business, account.email, "Support");
    await withMailbox(async (mailbox) => {
      await openAdmin(page, account, "/profile");
      const pending = page.getByRole("alert").filter({ hasText: /^Follow the link/ });
      const change = async (address: string) => {
        await page.getByRole("button", { name: "Change email" }).click();
        await page.locator('input[name="newEmail"]').fill(address);
        await page.locator('input[name="currentPassword"]').fill(account.password);
        await page.getByTestId("submit-profile-change-email-form-button").click();
        await expect(pending).toBeVisible();
        return mailed(mailbox, address, /https?:\/\/\S+/u);
      };
      const cancelled = await change(newEmail());
      await expect(page.getByText(account.email, { exact: true }).first()).toBeVisible();
      await page.getByRole("button", { name: "Cancel email change" }).click();
      await expect(pending).toHaveCount(0);
      await page.goto(cancelled);
      const invalid = page.getByText(/link is invalid/);
      const confirm = page.getByRole("button", { name: "Confirm email" });
      await expect(invalid.or(confirm)).toBeVisible();
      if (await confirm.isVisible()) {
        await confirm.click();
      }
      await expect(invalid).toBeVisible();

      await page.goto(adminOrigin + "/profile");
      const address = newEmail();
      await page.goto(await change(address));
      await expect(page.getByText("Confirm your new email")).toBeVisible();
      await confirm.click();
      await expect(page.getByText("Your email address has been changed.")).toBeVisible();
      await page.getByRole("button", { name: "Manage account" }).click();
      await expect(page).toHaveURL(adminOrigin + "/profile");
      await expect(page.getByText(address, { exact: true }).first()).toBeVisible();

      await page.goto(adminOrigin + "/confirm-email?error=invalid");
      await expect(page.getByText("Confirmation link is invalid")).toBeVisible();
    });
  },
);

zaytraTest(
  {
    ui: "UI-pfpw",
    aspect: "error",
    title: "the password window accepts only a valid and repeated new password",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/profile");
    await page.getByRole("button", { name: "Change password" }).click();
    const dialog = page.getByRole("dialog");
    const input = (name: string) => dialog.locator(`input[name="${name}"]`);
    const save = dialog.getByTestId("submit-profile-change-password-form-button");
    await expect(dialog.getByText("8 to 128 characters")).toBeVisible();
    await input("newPassword").fill("short");
    await expect(save).toBeDisabled();
    const password = newPassword();
    await input("newPassword").fill(password);
    await save.click();
    await expect(dialog.getByText("Password is required")).toBeVisible();
    await expect(dialog.getByText("Please confirm your password")).toBeVisible();
    await input("currentPassword").fill(account.password + "x");
    await input("confirmPassword").fill(password + "x");
    await save.click();
    await expect(dialog.getByText("Passwords do not match")).toBeVisible();
    await input("confirmPassword").fill(password);
    await save.click();
    await expect(dialog.getByText(incorrect)).toBeVisible();
    await input("currentPassword").fill(account.password);
    await save.click();
    await expect(page.getByText("Password updated successfully")).toBeVisible();
    await expect(dialog).toBeHidden();
  },
);

zaytraTest(
  {
    ui: "UI-pfsp",
    aspect: "happy-path",
    title: "a user without a password signs in with a code and sets the first password",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    const removed = await query(
      endpoints.databases.business,
      `delete from iam.auth_account where provider_id='credential'
       and user_id=(select id from iam.auth_user where email=$1) returning id`,
      [account.email],
    );
    expect(removed).toHaveLength(1);
    await withMailbox(async (mailbox) => {
      await page.goto(adminOrigin + "/sign-in?returnUrl=%2Fprofile");
      await enterEmail(page, account.email);
      await page.getByRole("button", { name: "Email code to " + account.email }).click();
      const code = await mailed(mailbox, account.email, otpPattern);
      await page.getByLabel("Verification code 1", { exact: true }).fill(code);
      await completeProfile(page);
      await expect(
        page.getByText("No password yet. You sign in with a one-time code."),
      ).toBeVisible();
      // Both changes need a current password.
      await expect(page.getByRole("button", { name: "Change email" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Enable 2FA" })).toHaveCount(0);

      await page.getByRole("button", { name: "Set password" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.locator('input[name="currentPassword"]')).toHaveCount(0);
      const password = newPassword();
      await dialog.locator('input[name="newPassword"]').fill(password);
      await dialog.locator('input[name="confirmPassword"]').fill(password);
      await dialog.getByTestId("submit-profile-change-password-form-button").click();
      await expect(page.getByText("Password updated successfully")).toBeVisible();
      await expect(page.getByRole("button", { name: "Change password" })).toBeVisible();

      await page.getByTestId("workspace-user-menu").click();
      await page.getByRole("menuitem", { name: "Logout" }).click();
      await signIn(page, { email: account.email, password });
      await expect(page.getByTestId("workspace-user-menu")).toBeVisible();
    });
  },
);

zaytraTest(
  {
    ui: "UI-pf2e",
    aspect: "error",
    title: "a wrong password or code does not change two-factor authentication",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/profile");
    await expect(page.getByText("Not enabled")).toBeVisible();
    const enable = page.getByRole("button", { name: "Enable 2FA" });
    const password = page.locator("#factor-password");
    await enable.click();
    await expect(enable).toBeDisabled();
    await expect(page.getByText(/2FA signs you out on all devices/)).toBeVisible();
    await password.fill(account.password + "x");
    await enable.click();
    await expect(page.getByText(incorrect)).toBeVisible();
    await password.fill(account.password);
    await enable.click();
    await expect(page.locator("form svg").first()).toBeVisible();
    const code = page.locator("#confirm-factor");
    const confirm = page.getByRole("button", { name: "Confirm and enable 2FA" });
    await code.fill("12a45");
    await expect(code).toHaveValue("1245");
    await expect(confirm).toBeDisabled();
    await code.fill("000000");
    await confirm.click();
    await expect(page.getByText(incorrect)).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.reload();
    await expect(page.getByText("Not enabled")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-pfss",
    aspect: "happy-path",
    title: "a user recognizes the signed-in devices and ends their sessions",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    const { payload } = await account.register();
    await query(
      endpoints.databases.business,
      "update iam.auth_session set ip_address=null where id=$1",
      [payload.sid],
    );
    await openAdmin(page, account, "/profile");
    const current = row(page, "Current session");
    await expect(current).toContainText(/Chrome on (macOS|Linux|Windows)/);
    await expect(current).toContainText("Just now");
    await expect(current.getByRole("button", { name: "Revoke" })).toHaveCount(0);
    const device = row(page, "Unknown on Unknown");
    await expect(device).toContainText("Unknown IP");
    await device.getByRole("button", { name: "Revoke" }).click();
    await expect(page.getByText("Session revoked")).toBeVisible();
    await expect(device).toHaveCount(0);

    // Leaving every device asks first.
    await page.getByRole("button", { name: "Sign out on all devices" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Sign out on all devices, including this one?");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(current).toBeVisible();

    const restore = await failAuth(page, "account/sessions");
    await page.reload();
    const retry = page.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    await expect(current).toHaveCount(0);
    await restore();
    await retry.click();
    await expect(current).toBeVisible();

    await expect(page.getByRole("button", { name: "Delete Account" })).toBeDisabled();
    await expect(page.getByText(/^Account deletion is not available here\./)).toBeVisible();
  },
);
