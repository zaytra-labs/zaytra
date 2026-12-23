import type { Page } from "@playwright/test";
import {
  adminOrigin,
  enableTwoFactor,
  enterEmail,
  failAuth,
  field,
  finishProfile,
  mailed,
  openAdmin,
  otpPattern,
  primary,
  signIn,
  useAdminBrowser,
  withMailbox,
} from "../../../../fixtures/admin-browser.js";
import { platformOAuth } from "../../../../fixtures/platform-oauth.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const incorrect = "Incorrect email, password or code. Try again.";
const firstDigit = (page: Page) => page.getByLabel("Verification code 1", { exact: true });

zaytraTest(
  {
    ui: "UI-s1st",
    aspect: "happy-path",
    title: "the sign-in steps explain themselves, reveal the password and lead back to the address",
  },
  async ({ page }) => {
    await page.goto(adminOrigin + "/sign-in");
    await expect(page.getByText("Welcome back! Please sign in to continue")).toBeVisible();
    await expect(
      page.getByText(/keep you signed in on this device for up to 7 days/),
    ).toBeVisible();

    // The browser refuses an empty and a malformed address before the next step.
    await primary(page).click();
    await expect(field(page, "password")).toHaveCount(0);
    await enterEmail(page, "not-an-address");
    await expect(field(page, "password")).toHaveCount(0);

    await enterEmail(page, "nobody@example.test");
    await expect(page.getByText("Enter the password associated with your account")).toBeVisible();
    const password = field(page, "password");
    await password.fill("wrong-password");
    await expect(password).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(password).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    await expect(password).toHaveAttribute("type", "password");

    // An unknown address gets the same answer as a wrong password.
    await primary(page).click();
    await expect(page.getByText(incorrect)).toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(field(page, "emailAddress")).toHaveValue("nobody@example.test");
    await expect(page.getByText(incorrect)).toHaveCount(0);
    await primary(page).click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(field(page, "emailAddress")).toHaveValue("nobody@example.test");
  },
);

zaytraTest(
  {
    ui: "UI-s1cd",
    aspect: "happy-path",
    title: "a user signs in with an email code after a wrong code and another method",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await withMailbox(async (mailbox) => {
      await page.goto(adminOrigin + "/sign-in?returnUrl=%2Fprofile");
      await enterEmail(page, account.email);
      const send = page.getByRole("button", { name: "Email code to " + account.email });
      await send.click();
      await expect(
        page.getByText("Enter the verification code sent to " + account.email),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: /Resend \([0-9]+\)/ })).toBeDisabled();
      await expect(primary(page)).toBeDisabled();

      const code = await mailed(mailbox, account.email, otpPattern);
      await firstDigit(page).fill(code === "000000" ? "111111" : "000000");
      await expect(page.getByText(incorrect)).toBeVisible();
      await expect(firstDigit(page)).toHaveValue("");

      // Digits can be typed one by one and corrected; the last one submits the code.
      await firstDigit(page).focus();
      await page.keyboard.type("9");
      await expect(page.getByLabel("Verification code 2", { exact: true })).toBeFocused();
      await page.keyboard.press("Backspace");
      await expect(firstDigit(page)).toHaveValue("");
      await expect(firstDigit(page)).toBeFocused();
      await page.keyboard.type(code);
      await finishProfile(page);
      await expect(page).toHaveURL(adminOrigin + "/profile");
    });
  },
);

zaytraTest(
  {
    ui: "UI-s1am",
    aspect: "happy-path",
    title: "a user leaves the email code step and signs in with the password",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await withMailbox(async () => {
      await page.goto(adminOrigin + "/sign-in?returnUrl=%2Fprofile");
      await enterEmail(page, account.email);
      await page.getByRole("button", { name: "Email code to " + account.email }).click();
      await page.getByRole("button", { name: "Use another method" }).click();
      await expect(field(page, "emailAddress")).toHaveValue(account.email);
      await signIn(page, account);
      await finishProfile(page);
    });
  },
);

zaytraTest(
  {
    ui: "UI-s1bc",
    aspect: "auth-forbidden",
    title: "a backup code replaces the authenticator once",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/profile");
    const { backupCodes } = await enableTwoFactor(page, account.password);
    expect(backupCodes.length).toBeGreaterThan(1);

    const useBackup = async (code: string) => {
      await signIn(page, account);
      await expect(page.getByText("Two-step verification")).toBeVisible();
      await page.getByRole("button", { name: "Use a backup code" }).click();
      await expect(page.getByText("Enter one of your single-use backup codes.")).toBeVisible();
      await field(page, "backupCode").fill(code);
      await primary(page).click();
    };
    await useBackup(backupCodes[0]);
    await page.getByTestId("workspace-user-menu").click();
    await page.getByRole("menuitem", { name: "Logout" }).click();

    await expect(field(page, "emailAddress")).toBeVisible();
    await useBackup(backupCodes[0]);
    await expect(page.getByText(incorrect)).toBeVisible();
    await page.getByRole("button", { name: "Use your authenticator app" }).click();
    await expect(
      page.getByText("Enter the 6-digit code from your authenticator app."),
    ).toBeVisible();
    await firstDigit(page).fill("000000");
    await expect(page.getByText(incorrect)).toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(field(page, "emailAddress")).toHaveValue(account.email);
  },
);

zaytraTest(
  {
    ui: "UI-s1rl",
    aspect: "error",
    title: "repeated wrong passwords make the user wait",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await page.goto(adminOrigin + "/sign-in");
    await enterEmail(page, account.email);
    const limited = page.getByText(/Too many attempts\. Try again in [0-9]+ s\./);
    await expect(async () => {
      await field(page, "password").fill(account.password + "x");
      await primary(page).click();
      await expect(limited).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 60000 });
    await expect(primary(page)).toBeDisabled();
  },
);

zaytraTest(
  {
    ui: "UI-s1ex",
    aspect: "recovery",
    title: "an expired attempt starts again from the same form",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await page.goto(adminOrigin + "/sign-in?returnUrl=%2Fprofile");
    await enterEmail(page, account.email);
    await field(page, "password").fill(account.password + "x");
    await primary(page).click();
    await expect(page.getByText(incorrect)).toBeVisible();

    await page.context().clearCookies({ name: /^zaytra_attempt_/ });
    await field(page, "password").fill(account.password);
    await primary(page).click();
    await expect(
      page.getByText("This sign-in attempt has expired. Please start again."),
    ).toBeVisible();
    await primary(page).click();
    await finishProfile(page);
  },
);

zaytraTest(
  {
    ui: "UI-s1lk",
    aspect: "happy-path",
    title: "the sign-in and sign-up pages keep the requested page and reject a foreign one",
  },
  async ({ page, request, endpoints }) => {
    await page.goto(adminOrigin + "/sign-in?returnUrl=%2Fprofile");
    await page.getByRole("link", { name: "Sign up" }).click();
    await expect(page).toHaveURL(adminOrigin + "/sign-up?returnUrl=%2Fprofile");
    await page.getByRole("link", { name: "Sign in" }).click();
    await expect(page).toHaveURL(adminOrigin + "/sign-in?returnUrl=%2Fprofile");

    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/profile");
    // A signed-in user has nothing to do on these pages.
    await page.goto(adminOrigin + "/sign-in?returnUrl=%2Fprofile");
    await expect(page).toHaveURL(adminOrigin + "/profile");
    for (const target of ["https://example.test/", "//example.test/"]) {
      await page.goto(adminOrigin + "/sign-up?returnUrl=" + encodeURIComponent(target));
      await expect(page).toHaveURL(adminOrigin + "/workspace");
    }
  },
);

zaytraTest(
  {
    ui: "UI-s1un",
    aspect: "recovery",
    title: "the sign-in page explains provider failures and recovers when the service returns",
  },
  async ({ page }) => {
    for (const [error, text] of Object.entries({
      account_not_linked: /An account with this email already exists/,
      unavailable: "Sign-in is temporarily unavailable. Try again in a moment.",
      config: "Sign-in is not configured correctly. Contact support.",
    })) {
      await page.goto(adminOrigin + "/sign-in?error=" + error);
      await expect(page.getByText(text)).toBeVisible();
    }
    for (const path of ["/sign-in", "/sign-up"]) {
      const restore = await failAuth(page, "configuration");
      await page.goto(adminOrigin + path);
      const retry = page.getByRole("button", { name: "Try again" });
      await expect(retry).toBeVisible();
      await expect(field(page, "emailAddress")).toHaveCount(0);
      await restore();
      await retry.click();
      await expect(field(page, "emailAddress")).toBeVisible();
    }
  },
);
