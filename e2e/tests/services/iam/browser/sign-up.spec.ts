import { randomBytes, randomUUID } from "node:crypto";
import {
  adminOrigin,
  completeProfile,
  field,
  primary,
  signUp,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { platformOAuth } from "../../../../fixtures/platform-oauth.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const newAccount = () => ({
  email: "new-" + randomUUID() + "@example.test",
  password: randomBytes(24).toString("base64url"),
});

zaytraTest(
  {
    ui: "UI-sunm",
    aspect: "happy-path",
    title: "a new user enters the optional name and skips the profile step",
  },
  async ({ page }) => {
    await page.goto(adminOrigin + "/sign-up?returnUrl=%2Fprofile");
    await expect(page.getByText("Create your account")).toBeVisible();
    await expect(page.getByText("At least 8 characters.")).toBeVisible();
    await expect(page.getByText("Optional", { exact: true })).toHaveCount(2);
    await field(page, "firstName").fill("New");
    await field(page, "lastName").fill("Person");
    await signUp(page, newAccount());
    await expect(page).toHaveURL(adminOrigin + "/profile", { timeout: 15000 });
    await expect(page.getByTestId("profile-name")).toHaveText("New Person");
  },
);

zaytraTest(
  {
    ui: "UI-suer",
    aspect: "error",
    title: "a taken address and a short password keep the user on the sign-up page",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await page.goto(adminOrigin + "/sign-up");
    await signUp(page, { email: account.email, password: "short" });
    await expect(page).toHaveURL(adminOrigin + "/sign-up");
    await expect(field(page, "password")).toHaveJSProperty("validity.valid", false);
    await field(page, "password").fill(account.password);
    await primary(page).click();
    await expect(page.getByText("That email address is taken. Sign in instead.")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-sucl",
    aspect: "auth-forbidden",
    title: "an installation without password sign-up shows no form",
  },
  async ({ page }) => {
    // Only the offered methods change; the page itself is the real one.
    await page.route("**/api/auth/configuration", async (route) => {
      const response = await route.fetch();
      const configuration = await response.json();
      const { methods } = configuration;
      const password = { ...methods.password, signUp: false };
      await route.fulfill({
        response,
        json: { ...configuration, methods: { ...methods, password } },
      });
    });
    await page.goto(adminOrigin + "/sign-up");
    await expect(page.getByText("Sign-up is currently closed.")).toBeVisible();
    await expect(field(page, "emailAddress")).toHaveCount(0);
    await page.getByRole("link", { name: "Sign in" }).click();
    await expect(field(page, "emailAddress")).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign up" })).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: "UI-obrd",
    aspect: "error",
    title: "a new user must enter a valid name before any other page opens",
  },
  async ({ page }) => {
    await page.goto(adminOrigin + "/sign-up?returnUrl=%2Fworkspace");
    await signUp(page, newAccount());
    await expect(page.getByRole("heading", { name: "Complete Your Profile" })).toBeVisible();
    await page.goto(adminOrigin + "/profile");
    await expect(page).toHaveURL(/\/onboarding\/complete-profile\?returnUrl=%2Fprofile$/);

    const submit = page.getByTestId("complete-profile-submit-button");
    await page.getByTestId("complete-profile-first-name-input").fill("   ");
    await submit.click();
    await expect(page.getByText("First name is required")).toBeVisible();
    await expect(page.getByText("Last name is required")).toBeVisible();
    const long = "a".repeat(51);
    await page.getByTestId("complete-profile-first-name-input").fill(long);
    await page.getByTestId("complete-profile-last-name-input").fill(long);
    await submit.click();
    await expect(page.getByText("First name must be 50 characters or less")).toBeVisible();
    await expect(page.getByText("Last name must be 50 characters or less")).toBeVisible();
    await completeProfile(page);
    await expect(page).toHaveURL(adminOrigin + "/profile", { timeout: 15000 });
  },
);
