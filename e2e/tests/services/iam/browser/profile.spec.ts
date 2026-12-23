import { randomUUID } from "node:crypto";
import {
  adminOrigin,
  enableTwoFactor,
  enterEmail,
  failOperation,
  field,
  observeGraphql,
  openAdmin,
  png,
  primary,
  signIn,
  totp,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { platformOAuth } from "../../../../fixtures/platform-oauth.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: ["UI-pr0f", "UI-dscd", "UI-lang", "UI-thme"],
    aspect: "happy-path",
    title: "a user edits the profile, keeps unsaved changes and chooses the theme and the language",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/profile");
    const name = page.getByTestId("profile-name");
    const dialog = page.getByRole("dialog");
    const edit = page.getByRole("button", { name: "Edit", exact: true }).last();

    // An untouched form closes at once; a changed one asks before it drops the text.
    await edit.click();
    const firstName = dialog.getByTestId("edit-profile-first-name-input");
    await firstName.fill("Unsaved");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Stay", exact: true }).click();
    await expect(firstName).toHaveValue("Unsaved");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Leave", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(name).toHaveText("Test Owner");

    await edit.click();
    await firstName.fill("Edited");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Profile updated successfully")).toBeVisible();
    await expect(name).toHaveText("Edited Owner");

    const root = page.locator("html");
    await page.getByRole("radio", { name: /^Dark/ }).click();
    await expect(root).toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(root).toHaveClass(/\bdark\b/);
    await page.getByRole("radio", { name: /^Light/ }).click();
    await expect(root).not.toHaveClass(/\bdark\b/);

    await page.goto(adminOrigin + "/workspace");
    await page.getByTestId("shell-locale-menu").click();
    await page.getByRole("menuitem", { name: "Deutsch" }).click();
    await expect(root).toHaveAttribute("lang", "de");
    await page.reload();
    await expect(root).toHaveAttribute("lang", "de");
  },
);

zaytraTest(
  {
    sc: ["SC-f2zs", "SC-ea79"],
    ui: "UI-pf2a",
    aspect: "happy-path",
    title: "a user enables two-factor authentication, signs in with a code and disables it",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/profile");
    // The change ends every session, so the next sign-in needs the password and a code.
    const { key } = await enableTwoFactor(page, account.password);
    const challenge = async () => {
      const digit = page.getByLabel("Verification code 1", { exact: true });
      await expect(digit).toBeVisible();
      await digit.fill(totp(key));
    };
    await signIn(page, account);
    await challenge();
    await expect(page.getByTestId("workspace-user-menu")).toBeVisible();
    await page.goto(adminOrigin + "/profile");
    await expect(page.getByText("Enabled", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Disable 2FA" }).click();
    await page.locator("#factor-password").fill(account.password);
    await page.getByRole("button", { name: "Disable 2FA" }).click();

    await expect(field(page, "emailAddress")).toBeVisible();
    await signIn(page, account);
    await expect(page.getByTestId("workspace-user-menu")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-s1er",
    aspect: "error",
    title: "a wrong password keeps the user on the sign-in page",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await page.goto(adminOrigin + "/sign-in");
    await enterEmail(page, account.email);
    await field(page, "password").fill(account.password + "x");
    await primary(page).click();
    await expect(page.locator('[data-zaytra-element="alert"]')).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(field(page, "password")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: ["UI-pfav", "UI-pflc"],
    aspect: "happy-path",
    title: "a user crops, saves and removes the photo and changes the language in the window",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/profile");
    const dialog = page.getByRole("dialog");
    const save = page.getByTestId("submit-profile-edit-profile-form-button");
    const avatar = page.getByTestId("profile-avatar");
    await avatar.click();
    await expect(save).toBeDisabled();
    const choose = async (action: "Apply" | "Cancel") => {
      const chooser = page.waitForEvent("filechooser");
      await page.getByTestId("edit-profile-avatar-upload-button").click();
      await (await chooser).setFiles(png("photo.png", 256));
      await expect(dialog.getByText("Crop Photo")).toBeVisible();
      await dialog.getByRole("button", { name: action, exact: true }).last().click();
      await expect(dialog.getByText("Crop Photo")).toHaveCount(0);
    };
    await choose("Cancel");
    await expect(save).toBeDisabled();
    await choose("Apply");
    await expect(page.getByRole("button", { name: "Change Photo" })).toBeVisible();
    await expect(save).toBeEnabled({ timeout: 30000 });
    await save.click();
    await expect(avatar.locator("img")).toBeVisible();

    await avatar.click();
    await page.getByTestId("edit-profile-avatar-remove-button").click();
    await save.click();
    await expect(avatar.locator("img")).toHaveCount(0);

    await avatar.click();
    await page.getByTestId("edit-profile-locale-select").click();
    await page.getByRole("option", { name: "German" }).click();
    await save.click();
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
  },
);

zaytraTest(
  {
    ui: "UI-pfth",
    aspect: "happy-path",
    title: "the automatic theme follows the system",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await page.emulateMedia({ colorScheme: "light" });
    await openAdmin(page, account, "/profile");
    await page.getByRole("radio", { name: /^Auto/ }).click();
    const root = page.locator("html");
    await expect(root).not.toHaveClass(/\bdark\b/);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(root).toHaveClass(/\bdark\b/);

    await page.getByTestId("shell-theme-menu").click();
    await page.getByRole("menuitem", { name: "Light" }).click();
    await expect(root).not.toHaveClass(/\bdark\b/);
    await expect(page.getByRole("radio", { name: /^Light/ })).toBeChecked();
  },
);

zaytraTest(
  {
    ui: "UI-pfoi",
    aspect: "error",
    title: "only a verified user can enter an operator invitation, and a wrong code is refused",
  },
  async ({ page, request, endpoints, browser }) => {
    const unverified = await platformOAuth(request, endpoints.iam);
    await unverified.register();
    await openAdmin(page, unverified, "/profile");
    await expect(page.getByText("Unverified", { exact: true })).toBeVisible();
    await expect(page.getByTestId("profile-actions-button")).toHaveCount(0);

    const verified = await recipientAccount(request, endpoints);
    const context = observeGraphql(await browser.newContext());
    try {
      const other = await context.newPage();
      await openAdmin(other, verified, "/profile");
      await other.getByTestId("profile-actions-button").click();
      await other.getByRole("menuitem", { name: "Accept operator invitation" }).click();
      const dialog = other.getByRole("alertdialog");
      await dialog.getByPlaceholder("Invitation code from your email").fill(randomUUID());
      await dialog.getByRole("button", { name: "Confirm", exact: true }).click();
      await expect(dialog.getByText("Unable to confirm this invitation.")).toBeVisible();
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
    } finally {
      await context.close();
    }
  },
);

zaytraTest(
  {
    ui: "UI-pfer",
    aspect: "error",
    title: "a profile that could not be saved keeps the text and can be saved again",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/profile");
    await page.getByRole("button", { name: "Edit", exact: true }).last().click();
    const dialog = page.getByRole("dialog");
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    // A stored name can be replaced but not cleared.
    await dialog.getByTestId("edit-profile-first-name-input").fill("  ");
    await dialog.getByTestId("edit-profile-last-name-input").fill("");
    await save.click();
    await expect(dialog.getByText("First name is required")).toBeVisible();
    await expect(dialog.getByText("Last name is required")).toBeVisible();
    await dialog.getByTestId("edit-profile-first-name-input").fill(" Test ");
    await dialog.getByTestId("edit-profile-last-name-input").fill("Renamed");
    const restore = await failOperation(page, "UpdateProfile");
    await save.click();
    await expect(dialog.getByTestId("form-error-transport")).toBeVisible();
    await expect(dialog.getByTestId("edit-profile-last-name-input")).toHaveValue("Renamed");
    await restore();
    await save.click();
    await expect(page.getByText("Profile updated successfully")).toBeVisible();
    await expect(page.getByTestId("profile-name")).toHaveText("Test Renamed");
  },
);
