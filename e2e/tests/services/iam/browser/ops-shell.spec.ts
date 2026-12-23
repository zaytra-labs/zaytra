import {
  adminOrigin,
  ageSessions,
  assignOperator,
  asOperator,
  failOperation,
  field,
  openOps,
  opsOrigin,
  refusedOpsSignIn,
  signIn,
  submitPassword,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { query } from "../../../../fixtures/database.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const roles = ["Owner", "Admin", "Support", "Auditor"] as const;
const noRole = "This account has no operator role on this installation.";
const orphan = /^Your operator access could not be confirmed\./;

zaytraTest(
  {
    ui: "UI-opnv",
    aspect: "happy-path",
    title: "every operator role opens each section of Ops from the sidebar",
  },
  async ({ browser, request, endpoints }) => {
    for (const role of roles) {
      await asOperator({ browser, request, endpoints }, role, async (page) => {
        const navigation = page.getByRole("navigation", { name: "Ops navigation" });
        for (const [label, path] of [
          ["Projects", "/projects"],
          ["Technical profiles", "/profiles"],
          ["Operators", "/operators"],
          ["Health", "/health"],
          ["Workflow runs", "/runs"],
          ["Settings", "/settings"],
          ["Organizations", "/organizations"],
        ]) {
          const link = navigation.getByRole("link", { name: label, exact: true });
          await link.click();
          await expect(page).toHaveURL(opsOrigin + path);
          await expect(link).toHaveAttribute("aria-current", "page");
          await expect(page.getByRole("heading").first()).toBeVisible();
          await expect(page.getByTestId("error-state")).toHaveCount(0);
        }
      });
    }
  },
);

zaytraTest(
  {
    ui: "UI-opso",
    aspect: "happy-path",
    title: "an operator sees the role of the session and signs out of Ops",
  },
  async ({ page, request, endpoints }) => {
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Support");
    await expect(page.getByTestId("ops-sidebar")).toContainText("Ops");
    // A signed-in operator does not see the sign-in page again.
    await page.goto(opsOrigin + "/sign-in?returnUrl=%2Fhealth");
    await expect(page).toHaveURL(opsOrigin + "/health");
    await page.getByRole("button", { name: "Operator menu" }).click();
    await expect(page.getByText("Support · Ops session")).toBeVisible();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(opsOrigin + "/sign-in");
    await page.goto(opsOrigin + "/health");
    await expect(page).toHaveURL(opsOrigin + "/sign-in?returnUrl=%2Fhealth");
    await expect(field(page, "emailAddress")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-oprd",
    aspect: "happy-path",
    title: "Ops sends account pages to the Admin and explains an unknown address",
  },
  async ({ page, request, endpoints }) => {
    for (const path of ["/sign-up", "/forgot-password"]) {
      await page.goto(opsOrigin + path);
      await expect(page).toHaveURL(adminOrigin + path);
    }
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Auditor", "/health");
    for (const path of ["/", "/workspace"]) {
      await page.goto(opsOrigin + path);
      await expect(page).toHaveURL(opsOrigin + "/organizations");
      await expect(page.getByTestId("ops-sidebar")).toBeVisible();
    }
    await page.goto(opsOrigin + "/extensions/unknown/page");
    await expect(page.getByText("This console page is not available to your role.")).toBeVisible();
    await page.goto(opsOrigin + "/unknown-page");
    await expect(
      page.getByText("Either you typed a wrong URL, or you followed a bad link."),
    ).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-opgt",
    aspect: "recovery",
    title: "an operator enters Ops after the role is assigned and leaves it after the role is lost",
  },
  async ({ page, request, endpoints }) => {
    const database = endpoints.databases.business;
    const account = await recipientAccount(request, endpoints);
    await refusedOpsSignIn(page, account);

    await openOps(page, database, account, "Support");
    await expect(page.getByRole("heading", { name: "Organizations" })).toBeVisible();
    const removed = await query(
      database,
      `delete from iam.operator_assignment where user_id=(
         select id from iam.auth_user where email=$1) returning user_id`,
      [account.email],
    );
    expect(removed).toHaveLength(1);
    await page.reload();
    await expect(
      page.getByText(noRole).or(page.getByText(orphan)).or(field(page, "emailAddress")),
    ).toBeVisible();
    await expect(page.getByTestId("ops-sidebar")).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: "UI-opun",
    aspect: "recovery",
    title: "an operator whose role could not be read tries again",
  },
  async ({ page, request, endpoints }) => {
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Admin");
    const restore = await failOperation(page, "CurrentOperator");
    await page.reload();
    await expect(page.getByText(orphan)).toBeVisible();
    await restore();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { name: "Organizations" })).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-opre",
    aspect: "auth-forbidden",
    title: "an old sign-in is confirmed before Ops accepts a change",
  },
  async ({ page, request, endpoints }) => {
    const database = endpoints.databases.business;
    const operator = await recipientAccount(request, endpoints);
    const target = await recipientAccount(request, endpoints);
    await query(database, "UPDATE iam.auth_user SET status='blocked' WHERE email=$1", [
      target.email,
    ]);
    await openOps(page, database, operator, "Owner", "/operators");
    await ageSessions(database, operator.email);
    const user = page.getByLabel("User ID", { exact: true }).last();
    const unblock = page.getByRole("button", { name: "Unblock" });
    await user.fill(target.user.id);
    await unblock.click();

    const dialog = page.getByRole("dialog").filter({ hasText: "Verify it's you" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(user).toHaveValue(target.user.id);
    await page.getByRole("button", { name: "Sign in again" }).click();
    await field(page, "password").fill(operator.password);
    await submitPassword(page);
    await expect(dialog).toBeHidden();
    await unblock.click();
    await expect(page.getByText("User unblocked")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-opsw",
    aspect: "auth-forbidden",
    title: "a second operator in the same browser replaces the first one in every tab",
  },
  async ({ page, request, endpoints, context }) => {
    const database = endpoints.databases.business;
    const first = await recipientAccount(request, endpoints);
    const second = await recipientAccount(request, endpoints);
    await openOps(page, database, first, "Owner", "/settings");
    await assignOperator(database, second.email, "Support");
    const other = await context.newPage();
    await other.goto(opsOrigin + "/organizations");
    await other.getByRole("button", { name: "Operator menu" }).click();
    await other.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    await signIn(other, second);
    await expect(other).toHaveURL(opsOrigin + "/organizations");
    await page.goto(opsOrigin + "/organizations");
    await page.getByRole("button", { name: "Operator menu" }).click();
    await expect(page.getByText("Support · Ops session")).toBeVisible();
  },
);
