import type { Page } from "@playwright/test";
import {
  ageSessions,
  enableTwoFactor,
  field,
  mailed,
  openAdmin,
  otpPattern,
  primary,
  signIn,
  totp,
  useAdminBrowser,
  withMailbox,
} from "../../../../fixtures/admin-browser.js";
import { query } from "../../../../fixtures/database.js";
import { platformOAuth } from "../../../../fixtures/platform-oauth.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const incorrect = "Incorrect email, password or code. Try again.";
const recent = "Sign in again, then repeat this action to confirm it.";
const others = (page: Page) => page.getByRole("button", { name: "Sign out all other sessions" });
const identity = (page: Page) => page.getByRole("dialog").filter({ hasText: "Verify it's you" });

zaytraTest(
  {
    ui: "UI-rvpw",
    aspect: "auth-forbidden",
    title: "an old sign-in is confirmed with the password before other devices are signed out",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    const { tokens } = await account.register();
    await openAdmin(page, account, "/profile");
    await ageSessions(endpoints.databases.business, account.email);

    // Closing the check keeps the other device and offers the check again.
    await others(page).click();
    const dialog = identity(page);
    await expect(
      dialog.getByText("Confirm your identity to continue with this change."),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(page.getByText(recent)).toBeVisible();
    expect((await account.sessions(tokens.access_token)).status()).toBe(200);
    await page.getByRole("button", { name: "Sign in again" }).click();

    await field(page, "password").fill(account.password + "x");
    await primary(page).click();
    await expect(dialog.getByText(incorrect)).toBeVisible();
    await field(page, "password").fill(account.password);
    await primary(page).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByText("Identity confirmed. Repeat the action to continue."),
    ).toBeVisible();
    expect((await account.sessions(tokens.access_token)).status()).toBe(200);

    await others(page).click();
    await expect(page.getByText(/^[0-9]+ sessions? signed out$/)).toBeVisible();
    expect((await account.sessions(tokens.access_token)).status()).toBe(401);
    await expect(others(page)).toBeDisabled();
  },
);

zaytraTest(
  {
    ui: "UI-rvcd",
    aspect: "happy-path",
    title: "an old sign-in is confirmed with an email code",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    // A code for an unconfirmed address would end the sessions opened before it.
    await query(
      endpoints.databases.business,
      "update iam.auth_user set email_verified=true where email=$1",
      [account.email],
    );
    await withMailbox(async (mailbox) => {
      await openAdmin(page, account, "/profile");
      await ageSessions(endpoints.databases.business, account.email);
      await page.getByRole("button", { name: "Revoke", exact: true }).click();
      const dialog = identity(page);
      const send = dialog.getByRole("button", { name: "Send a code to " + account.email });
      await send.click();
      await expect(dialog.getByRole("button", { name: /Resend \([0-9]+\)/ })).toBeDisabled();
      const code = await mailed(mailbox, account.email, otpPattern);
      const digit = dialog.getByLabel("Verification code 1", { exact: true });
      await digit.fill(code === "000000" ? "111111" : "000000");
      await expect(dialog.getByText(incorrect)).toBeVisible();
      await digit.fill(code);
      await expect(dialog).toBeHidden();
      await page.getByRole("button", { name: "Revoke", exact: true }).first().click();
      await expect(page.getByText("Session revoked")).toBeVisible();
    });
  },
);

zaytraTest(
  {
    ui: "UI-rv2f",
    aspect: "happy-path",
    title: "a user with two-factor authentication also enters a second factor",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/profile");
    const { key, backupCodes } = await enableTwoFactor(page, account.password);
    await signIn(page, account);
    await page.getByLabel("Verification code 1", { exact: true }).fill(totp(key));
    await page.getByTestId("workspace-user-menu").click();
    await page.getByRole("menuitem", { name: "Account" }).click();
    await ageSessions(endpoints.databases.business, account.email);

    await page.getByRole("button", { name: "Disable 2FA" }).click();
    await page.locator("#factor-password").fill(account.password);
    await page.getByRole("button", { name: "Disable 2FA" }).click();
    const dialog = identity(page);
    await field(page, "password").fill(account.password);
    await primary(page).click();
    await dialog.getByRole("button", { name: "Use a backup code" }).click();
    await field(page, "backupCode").fill(backupCodes[0]);
    await primary(page).click();
    await expect(dialog).toBeHidden();

    await page.locator("#factor-password").fill(account.password);
    await page.getByRole("button", { name: "Disable 2FA" }).click();
    await expect(field(page, "emailAddress")).toBeVisible();
  },
);
