import { randomBytes } from "node:crypto";
import {
  adminOrigin,
  enterEmail,
  field,
  finishProfile,
  mailed,
  primary,
  signIn,
  useAdminBrowser,
  withMailbox,
} from "../../../../fixtures/admin-browser.js";
import { platformOAuth } from "../../../../fixtures/platform-oauth.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: "UI-rcrq",
    aspect: "happy-path",
    title: "a reset request gives the same answer for an unknown address",
  },
  async ({ page }) => {
    await withMailbox(async (mailbox) => {
      await page.goto(adminOrigin + "/forgot-password");
      const send = page.getByRole("button", { name: "Send reset link" });
      await send.click();
      await expect(page.getByText("Check your email")).toHaveCount(0);
      await field(page, "emailAddress").fill("nobody@example.test");
      await send.click();
      await expect(page.getByText("Check your email")).toBeVisible();
      await page.getByRole("button", { name: "Back to sign in" }).click();
      await expect(page).toHaveURL(adminOrigin + "/sign-in");
      expect(mailbox.mail).toHaveLength(0);
    });
  },
);

zaytraTest(
  {
    ui: "UI-rcst",
    aspect: "happy-path",
    title: "a user sets a valid new password and the previous one stops working",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await withMailbox(async (mailbox) => {
      await page.goto(adminOrigin + "/forgot-password?email=" + encodeURIComponent(account.email));
      await page.getByRole("button", { name: "Send reset link" }).click();
      const mail = await mailed(mailbox, account.email, /[^]+/u);
      await page.goto(account.recoveryLink(mail).url);
      const submit = page.getByRole("button", { name: "Reset password" });
      await field(page, "newPassword").fill("short");
      await field(page, "confirmPassword").fill("short");
      await submit.click();
      await expect(
        page.getByText("Your password must contain 8 or more characters."),
      ).toBeVisible();
      const replacement = randomBytes(24).toString("base64url");
      await field(page, "newPassword").fill(replacement);
      await submit.click();
      await expect(page.getByText("Passwords don't match.")).toBeVisible();
      await field(page, "confirmPassword").fill(replacement);
      await submit.click();
      const done = page.getByText(
        "Your password has been changed and you were signed out everywhere.",
      );
      await expect(done).toBeVisible();
      await page.reload();
      await expect(done).toBeVisible();
      await page.getByRole("button", { name: "Sign in" }).click();

      await enterEmail(page, account.email);
      await field(page, "password").fill(account.password);
      await primary(page).click();
      await expect(page.getByText("Incorrect email, password or code. Try again.")).toBeVisible();
      await page.goto(adminOrigin + "/sign-in?returnUrl=%2Fprofile");
      await signIn(page, { email: account.email, password: replacement });
      await finishProfile(page);
    });
  },
);

zaytraTest(
  {
    ui: "UI-rcln",
    aspect: "error",
    title: "a broken recovery or verification link leads to the next step",
  },
  async ({ page }) => {
    await page.goto(adminOrigin + "/reset-password");
    const password = randomBytes(24).toString("base64url");
    await field(page, "newPassword").fill(password);
    await field(page, "confirmPassword").fill(password);
    await page.getByRole("button", { name: "Reset password" }).click();
    await expect(page.getByText("This link is invalid or has expired")).toBeVisible();
    await page.getByRole("button", { name: "Request a new link" }).click();
    await expect(page).toHaveURL(adminOrigin + "/forgot-password");

    await page.goto(adminOrigin + "/verify-email");
    await expect(page.getByText("Verification link is invalid")).toBeVisible();
    await page.goto(adminOrigin + "/verify-email?result=success");
    await expect(
      page.getByText("Your email address has been verified. You can now sign in."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(adminOrigin + "/sign-in");
  },
);

zaytraTest(
  {
    ui: "UI-rccf",
    aspect: "auth-forbidden",
    title: "a signed-out user signs in before a new email address is confirmed",
  },
  async ({ page }) => {
    await page.goto(adminOrigin + "/confirm-email");
    await expect(page).toHaveURL(adminOrigin + "/sign-in?returnUrl=%2Fconfirm-email");
    await expect(field(page, "emailAddress")).toBeVisible();
  },
);
