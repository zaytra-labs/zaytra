import {
  adminOrigin,
  failAuth,
  field,
  openAdmin,
  openWorkspace,
  signIn,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { platformOAuth } from "../../../../fixtures/platform-oauth.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: "UI-ssdl",
    aspect: "happy-path",
    title: "a signed-out user returns to the requested page after the sign-in",
  },
  async ({ page, request, endpoints }) => {
    const { account, projectPath } = await openWorkspace(
      { page, request, endpoints },
      () => "/workspace",
    );
    await page.goto(adminOrigin + "/");
    await expect(page).toHaveURL(adminOrigin + "/workspace");
    await page.getByTestId("workspace-user-menu").click();
    await page.getByRole("menuitem", { name: "Logout" }).click();
    await expect(field(page, "emailAddress")).toBeVisible();

    const path = projectPath + "/files?pageSize=50";
    await page.goto(adminOrigin + path);
    await expect(page).toHaveURL(adminOrigin + "/sign-in?returnUrl=" + encodeURIComponent(path));
    await signIn(page, account);
    await expect(page).toHaveURL(new RegExp(projectPath + "/files"));
  },
);

zaytraTest(
  {
    ui: "UI-ssmn",
    aspect: "happy-path",
    title: "the user menu names the account and opens its pages",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/workspace");
    const menu = page.getByTestId("workspace-user-menu");
    await menu.click();
    await expect(page.getByRole("menu").getByText("Test Owner")).toBeVisible();
    await expect(page.getByRole("menu").getByText(account.email)).toBeVisible();
    await page.getByRole("menuitem", { name: "Account" }).click();
    await expect(page).toHaveURL(adminOrigin + "/profile");
    await expect(page.getByTestId("profile-name")).toBeVisible();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await menu.click();
    await page.getByRole("menuitem", { name: "Workspace" }).click();
    await expect(page).toHaveURL(adminOrigin + "/workspace");
  },
);

zaytraTest(
  {
    ui: "UI-sstb",
    aspect: "auth-forbidden",
    title: "a sign-out and a sign-in reach the other tabs of the browser",
  },
  async ({ page, context, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/workspace");
    const second = await context.newPage();
    await second.goto(adminOrigin + "/profile");
    await expect(second.getByTestId("profile-name")).toBeVisible();
    await page.getByTestId("workspace-user-menu").click();
    await page.getByRole("menuitem", { name: "Logout" }).click();
    await expect(field(page, "emailAddress")).toBeVisible();
    await expect(field(second, "emailAddress")).toBeVisible();
    await signIn(page, account);
    await expect(page.getByTestId("workspace-user-menu")).toBeVisible();
    await expect(second.getByTestId("workspace-user-menu")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-ssrv",
    aspect: "auth-forbidden",
    title: "a session revoked on another device ends at the next page load",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    const { tokens } = await account.register();
    await openAdmin(page, account, "/workspace");
    expect((await account.revoke(tokens.access_token, "revoke-others")).status()).toBe(200);
    await page.reload();
    await expect(field(page, "emailAddress")).toBeVisible();
  },
);

zaytraTest(
  {
    sc: "SC-a5p3",
    ui: "UI-ssrl",
    aspect: "recovery",
    title: "a reload during a session refresh keeps the user signed in",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/workspace");
    for (let attempt = 0; attempt < 5; attempt++) {
      const refresh = page.waitForRequest((sent) => sent.url().endsWith("/refresh"));
      const reload = page.reload({ waitUntil: "commit" });
      await refresh;
      await reload.catch(() => undefined);
    }
    await page.reload();
    await expect(page.getByTestId("workspace-user-menu")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-ssun",
    aspect: "recovery",
    title: "an unavailable sign-in service can be retried, and an unconfirmed sign-out is reported",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    await account.register();
    await openAdmin(page, account, "/workspace");
    const unavailable = page.getByText("The sign-in service is temporarily unavailable.");
    const restore = await failAuth(page, "refresh");
    await page.reload();
    await expect(unavailable).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await restore();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("workspace-user-menu")).toBeVisible();

    await failAuth(page, "logout", 503, "LOGOUT_UNCONFIRMED");
    await page.getByTestId("workspace-user-menu").click();
    await page.getByRole("menuitem", { name: "Logout" }).click();
    const unconfirmed = page.getByText(/^Signed out locally\./);
    await expect(unconfirmed).toBeVisible();
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(unconfirmed).toHaveCount(0);
    await expect(field(page, "emailAddress")).toBeVisible();
  },
);
