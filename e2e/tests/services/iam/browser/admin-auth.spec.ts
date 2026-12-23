import { randomBytes, randomUUID } from "node:crypto";
import {
  adminOrigin as origin,
  clientAddress,
  enterEmail,
  field,
  finishProfile,
  mailed,
  otpPattern,
  signIn,
  signUp,
  useAdminBrowser,
  withMailbox,
} from "../../../../fixtures/admin-browser.js";
import { platformOAuth } from "../../../../fixtures/platform-oauth.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    sc: "SC-a5p2",
    aspect: "auth-forbidden",
    title: "Admin ingress rejects cross-origin requests and unknown API routes",
  },
  async ({ request }) => {
    for (const path of ["", "/unknown"]) {
      const res = await request.get(origin + "/api/auth" + path);
      expect(res.status()).toBe(404);
      expect(res.headers()["content-type"]).toContain("application/json");
    }
    const headers = { origin, "x-zaytra-auth": "1" };
    const invalidHeaders: Record<string, string>[] = [
      { "x-zaytra-auth": "1" },
      { ...headers, origin: "null" },
      { ...headers, origin: origin.replace("127.0.0.1", "localhost") },
      { ...headers, "sec-fetch-site": "same-site" },
      { origin },
      { ...headers, "content-type": "text/plain" },
    ];
    for (const invalid of invalidHeaders) {
      const response = await request.post(origin + "/api/auth/refresh", {
        headers: invalid,
        data: {},
      });
      expect([400, 403, 415]).toContain(response.status());
      expect(response.headers()["access-control-allow-origin"]).toBeUndefined();
    }
    const missing = await request.post(origin + "/api/auth/refresh", { headers, data: {} });
    expect(missing.status()).toBe(401);
    expect((await missing.json()).code).toBe("SIGN_IN_REQUIRED");
  },
);

zaytraTest(
  {
    sc: ["SC-a5p1", "SC-a5p3", "SC-a5p4"],
    aspect: "happy-path",
    title: "Admin replicas share Headless login, restore and logout",
  },
  async ({ page, context }) => {
    const email = "admin-" + randomUUID() + "@example.test";
    const password = randomBytes(24).toString("base64url");
    const errors: string[] = [];
    const replicas = new Map<string, string>();
    const currentRequests: string[][] = [];
    let restorations = 0;
    page.on("pageerror", (error) => errors.push(error.name));
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (url.pathname === "/graphql" && req.postDataJSON()?.operationName === "CurrentUser") {
        currentRequests.push(Object.keys(req.headers()));
      }
    });
    page.on("response", (response) => {
      const path = new URL(response.url()).pathname;
      if (path === "/api/auth/refresh") {
        restorations++;
      }
      if (path.startsWith("/api/auth/")) {
        replicas.set(path, response.headers()["x-test-replica"]);
      }
    });
    const doc = await page.goto(origin + "/sign-up?returnUrl=%2Fprofile");
    const nonce = doc?.headers()["content-security-policy"]?.match(/'nonce-([^']+)'/u)?.[1];
    expect(Buffer.from(nonce ?? "", "base64")).toHaveLength(16);
    const completed = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/auth/step");
    await signUp(page, { email, password });
    const response = await completed;
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(["accessToken", "expiresAt", "loginId", "status"]);
    expect(body.status).toBe("completed");
    expect(replicas.get("/api/auth/start")).not.toBe(replicas.get("/api/auth/step"));
    const devices = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/auth/account/sessions",
    );
    await finishProfile(page);
    const { sessions } = await (await devices).json();
    expect(sessions).toContainEqual(
      expect.objectContaining({
        isCurrent: true,
        ipAddress: clientAddress(),
      }),
    );
    expect(new URL(page.url()).pathname).toBe("/profile");
    const credentials = async () =>
      // The session presence cookie on Path=/ holds no token; the credentials are scoped.
      (await context.cookies(origin + "/api/auth/refresh")).filter(
        (x) => x.name.startsWith("zaytra_") && x.path === "/api/auth",
      );
    const [cookie] = await credentials();
    expect((await credentials()).length).toBe(1);
    expect(cookie.name).toBe("zaytra_refresh");
    expect(cookie.httpOnly && cookie.sameSite === "Lax" && cookie.path === "/api/auth").toBe(true);
    expect(cookie.value.split(".").length).toBe(5);
    expect(cookie.expires - Date.now() / 1000).toBeLessThanOrEqual(604800);
    expect((await context.cookies(origin + "/graphql")).some((x) => x.name === cookie.name)).toBe(
      false,
    );
    expect(
      await page.evaluate(
        (access) =>
          [
            JSON.stringify(localStorage),
            JSON.stringify(sessionStorage),
            document.documentElement.outerHTML,
            location.href,
          ].some((x) => x.includes(access)),
        body.accessToken,
      ),
    ).toBe(false);
    expect(restorations).toBe(1);
    await page.reload();
    await expect(page.getByText("Current session", { exact: true })).toBeVisible();
    expect(restorations).toBe(2);
    expect((await credentials())[0].value !== cookie.value).toBe(true);
    expect(currentRequests.length).toBeGreaterThanOrEqual(2);
    for (const keys of currentRequests) {
      expect(keys).toContain("authorization");
      expect(keys).not.toContain("x-project-name");
      expect(keys).not.toContain("x-organization-id");
    }
    await page.getByRole("button", { name: "Sign out on all devices" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Confirm", exact: true })
      .click();
    await expect(field(page, "emailAddress")).toBeVisible();
    expect((await credentials()).length).toBe(0);
    expect(new URL(page.url()).search).toBe("");
    await page.reload();
    await expect(field(page, "emailAddress")).toBeVisible();
    expect(errors).toEqual([]);
  },
);

zaytraTest(
  {
    sc: ["SC-a5p3", "SC-lv45"],
    aspect: "auth-forbidden",
    title: "two tabs spending the same refresh end that login",
  },
  async ({ context, page }) => {
    // Tabs take turns under a Web Lock. Only a browser without locks can spend a token twice.
    await context.addInitScript(() =>
      Object.defineProperty(navigator, "locks", { value: undefined }),
    );
    await page.goto(origin + "/sign-up?returnUrl=%2Fprofile");
    await signUp(page, {
      email: "tabs-" + randomUUID() + "@example.test",
      password: randomBytes(24).toString("base64url"),
    });
    await finishProfile(page);
    const second = await context.newPage();
    const refresh = origin + "/api/auth/refresh";
    const gate = Promise.withResolvers<void>();
    let waiting = 0;
    // Let both tabs send their original HttpOnly cookie before either receives a response.
    await context.route(
      refresh,
      async (route) => {
        if (++waiting === 2) {
          gate.resolve();
        }
        await gate.promise;
        await route.continue();
      },
      { times: 2 },
    );
    const results = Promise.all([page.waitForResponse(refresh), second.waitForResponse(refresh)]);
    await Promise.all([page.reload(), second.goto(origin + "/profile")]);
    const responses = await results;
    expect(responses.map((response) => response.status()).sort()).toEqual([200, 401]);
    expect((await responses.find((response) => response.status() === 401)!.json()).code).toBe(
      "SIGN_IN_REQUIRED",
    );
    const next = await context.request.post(refresh, {
      headers: { origin, "x-zaytra-auth": "1" },
      data: {},
    });
    expect(next.status()).toBe(401);
    expect((await next.json()).code).toBe("SIGN_IN_REQUIRED");
  },
);

zaytraTest(
  {
    sc: "SC-a5p1",
    aspect: "recovery",
    title: "an abandoned Headless attempt does not lock the browser or expose callback errors",
  },
  async ({ page }) => {
    const attempts = [];
    for (let index = 0; index < 4; index++) {
      const response = await page.request.post(origin + "/api/auth/start", {
        headers: { origin, "x-zaytra-auth": "1" },
        data: { channel: "headless", consent: true },
      });
      expect(response.status()).toBe(200);
      attempts.push(await response.json());
    }
    const names = (await page.context().cookies(origin + "/api/auth/callback"))
      .map((cookie) => cookie.name)
      .filter((name) => name.startsWith("zaytra_attempt_"));
    expect(names.sort()).toEqual(
      attempts
        .slice(1)
        .map(({ attemptId }) => "zaytra_attempt_" + attemptId)
        .sort(),
    );
    expect(attempts[0].url).toBeUndefined();
    const callback = new URL("/api/auth/callback", origin);
    callback.searchParams.set("state", randomBytes(32).toString("base64url"));
    callback.searchParams.set("error", "access_denied");
    await page.goto(callback.href);
    await expect(page).toHaveURL(origin + "/sign-in?error=denied");
    await expect(page.getByText("Sign-in was cancelled or denied.")).toBeVisible();
    await expect(field(page, "emailAddress")).toBeVisible();
  },
);

zaytraTest(
  {
    sc: "SC-a5p1",
    aspect: "recovery",
    title: "returning from social login starts a fresh attempt and respects the retry delay",
  },
  async ({ page }) => {
    await page.route("**/api/auth/configuration", async (route) => {
      const response = await route.fetch();
      const configuration = await response.json();
      await route.fulfill({
        response,
        json: {
          ...configuration,
          methods: { ...configuration.methods, social: [{ provider: "example", signUp: true }] },
        },
      });
    });
    const attempts: string[] = [];
    await page.route("**/api/auth/step", async (route) => {
      const { attemptId } = route.request().postDataJSON();
      attempts.push(attemptId);
      // Keep the original React state alive as the browser would on a back/forward cache restore.
      if (attempts.length === 1) {
        await route.fulfill({ json: { status: "redirect", url: "#return" } });
      } else {
        await route.fulfill({
          status: 429,
          headers: { "Retry-After": "2" },
          json: { code: "RATE_LIMITED" },
        });
      }
    });
    await page.goto(origin + "/sign-in");
    const social = page.getByRole("button", { name: "Continue with example" });
    await social.click();
    await expect(page).toHaveURL(origin + "/sign-in#return");
    await social.click();
    await expect(page.getByText(/Try again in [12] s\./)).toBeVisible();
    await expect(social).toBeDisabled();
    await expect(social).toBeEnabled({ timeout: 5000 });
    expect(new Set(attempts).size).toBe(2);
    expect(attempts).toHaveLength(2);
  },
);

zaytraTest(
  {
    sc: "SC-a5p1",
    aspect: "happy-path",
    ui: "UI-s1gn",
    title: "Headless login opens the requested Admin profile and can revoke another device",
  },
  async ({ request, endpoints, page }) => {
    const account = await platformOAuth(request, endpoints.iam);
    const original = await account.register();
    await page.goto(origin + "/sign-in?returnUrl=%2Fprofile");
    await expect(page.getByRole("button", { name: "Sign in on the IAM page" })).toHaveCount(0);
    await signIn(page, account);
    await finishProfile(page);
    expect(new URL(page.url()).pathname).toBe("/profile");
    expect(new URL(page.url()).search).toBe("");
    expect(
      (await (await account.sessions(original.tokens.access_token)).json()).sessions,
    ).toHaveLength(2);
    await page.getByRole("button", { name: "Revoke", exact: true }).click();
    await expect
      .poll(async () => (await account.sessions(original.tokens.access_token)).status())
      .toBe(401);
  },
);

zaytraTest(
  {
    sc: ["SC-a5p4", "SC-a5p6"],
    aspect: "happy-path",
    title: "Admin changes a password and email, refreshes the profile and signs out here",
  },
  async ({ page, request, endpoints }) => {
    const account = await platformOAuth(request, endpoints.iam);
    const sibling = await account.register();
    await page.goto(origin + "/sign-in?returnUrl=%2Fprofile");
    await signIn(page, account);
    await finishProfile(page);
    const password = randomBytes(24).toString("base64url");
    const email = "changed-" + randomUUID() + "@example.test";
    async function change(kind: "password" | "email", fields: Record<string, string>) {
      const name = "Change " + kind;
      await page.getByRole("button", { name, exact: true }).click();
      for (const [key, value] of Object.entries(fields)) {
        await page.locator('input[name="' + key + '"]').fill(value);
      }
      const changed = page.waitForResponse(
        (r) => new URL(r.url()).pathname === "/api/auth/account/" + kind + "/change",
      );
      await page
        .locator('[data-testid^="submit-"][data-testid$="form-button"]:visible')
        .last()
        .click();
      expect((await changed).status()).toBe(200);
      await expect(page.locator('input[name="currentPassword"]')).not.toBeVisible();
    }
    await change("password", {
      currentPassword: account.password,
      newPassword: password,
      confirmPassword: password,
    });
    expect((await account.sessions(sibling.tokens.access_token)).status()).toBe(401);
    await change("email", { currentPassword: password, newEmail: email });
    await expect(page.getByText(email, { exact: true }).first()).toBeVisible();
    await page.goto(origin + "/workspace");
    await page.getByTestId("workspace-user-menu").click();
    const logout = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/auth/logout");
    await page.getByText("Logout", { exact: true }).click();
    expect((await logout).status()).toBe(200);
    await expect(field(page, "emailAddress")).toBeVisible();
    expect(new URL(page.url()).search).toBe("");
    await signIn(page, { email, password });
    await expect(page.getByTestId("workspace-user-menu")).toBeVisible();
  },
);

zaytraTest(
  {
    sc: ["SC-a5p1", "SC-a5p5"],
    aspect: "recovery",
    title: "Admin password recovery and email code sign-in use the original browser",
  },
  async ({ request, endpoints, page }) => {
    await withMailbox(async (mailbox) => {
      const account = await platformOAuth(request, endpoints.iam);
      const original = await account.register();
      await page.goto(origin + "/sign-in");
      await enterEmail(page, account.email);
      await page.getByText("Forgot password?", { exact: true }).click();
      // The page carries the address from the sign-in step.
      await expect(field(page, "emailAddress")).toHaveValue(account.email);
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.getByText(/receive a link to reset your password/)).toBeVisible();
      const { url: link } = account.recoveryLink(await mailed(mailbox, account.email, /[^]+/u));
      // Opening the reset link while signed in must invalidate the page's own session too.
      await page.goto(origin + "/sign-in");
      await signIn(page, account);
      await expect(page.getByTestId("complete-profile-first-name-input")).toBeVisible();
      await page.goto(link);
      await expect(field(page, "newPassword")).toBeVisible();
      expect(page.url() === origin + "/reset-password").toBe(true);
      const replacement = randomBytes(24).toString("base64url");
      await field(page, "newPassword").fill(replacement);
      await field(page, "confirmPassword").fill(replacement);
      await page.getByRole("button", { name: "Reset password" }).click();
      await expect(page.getByText("Password updated", { exact: true })).toBeVisible();
      expect((await account.sessions(original.tokens.access_token)).status()).toBe(401);
      // The page clears its stale session after the success screen renders.
      await expect
        .poll(async () =>
          (await page.context().cookies(origin + "/api/auth/refresh")).some(
            (cookie) => cookie.name === "zaytra_refresh",
          ),
        )
        .toBe(false);
      await page.goto(link);
      await expect(page).toHaveURL(origin + "/reset-password?error=invalid");
      await expect(field(page, "newPassword")).toHaveCount(0);
      // Restrict only the method picker. OTP delivery and code exchange still use the real IAM.
      await page.route("**/api/auth/configuration", async (route) => {
        const response = await route.fetch();
        const configuration = await response.json();
        const { methods } = configuration;
        await route.fulfill({
          response,
          json: {
            ...configuration,
            methods: { ...methods, password: { ...methods.password, signIn: false } },
          },
        });
      });
      await page.goto(origin + "/sign-in?returnUrl=%2Fprofile");
      await field(page, "emailAddress").fill(account.email);
      await field(page, "emailAddress").press("Enter");
      await expect(field(page, "password")).toHaveCount(0);
      const otp = page.getByLabel("Verification code 1", { exact: true });
      await expect(otp).toBeVisible();
      // The code step submits itself once every digit is entered.
      await otp.fill(await mailed(mailbox, account.email, otpPattern));
      await finishProfile(page);
      expect(new URL(page.url()).pathname).toBe("/profile");
    });
  },
);
