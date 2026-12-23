import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  asOperator,
  confirmAction,
  openOps,
  openOpsOrganization,
  opsOrigin,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { query } from "../../../../fixtures/database.js";
import { memberSession } from "../../../../fixtures/membership.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

zaytraTest(
  {
    ui: "UI-oonf",
    aspect: "error",
    title: "an unknown organization is reported on both of its pages",
  },
  async ({ page, request, endpoints }) => {
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Support");
    const id = encodeGlobalIdByType(randomUUID(), GlobalIdEntity.Organization);
    for (const path of ["", "/limits"]) {
      await page.goto(opsOrigin + "/organizations/" + id + path);
      await expect(
        page.getByText("Organization not found.").or(page.getByTestId("error-state")),
      ).toBeVisible();
    }
    await page.goto(opsOrigin + "/organizations/malformed");
    await expect(page.getByTestId("error-state")).toContainText("Failed to load data");
    await button(page, "Back").click();
    await expect(page).toHaveURL(opsOrigin + "/organizations");
  },
);

zaytraTest(
  {
    ui: "UI-oohd",
    aspect: "happy-path",
    title: "the organization page keeps a billing hold apart from the operator hold",
  },
  async ({ page, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Admin");
    await openOpsOrganization(page, project.name);
    await expect(page.getByText("No hold was ever set.")).toBeVisible();
    await expect(page.getByText("No provider customer linked")).toBeVisible();
    const sections = page.getByRole("navigation", { name: "Organization sections" });
    await expect(sections.getByRole("link", { name: "Lifecycle and billing" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const dialog = page.getByRole("dialog");
    await button(page, "Set hold").first().click();
    await expect(
      dialog.getByText(/^The organization and its projects are suspended\./),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);

    await query(
      endpoints.databases.business,
      `update iam.organization set holds=jsonb_build_object('BILLING',jsonb_build_object(
         'active',true,'generation',1,'actor','billing','reason','Unpaid invoice',
         'changedAt',now())) where name=$1`,
      [project.name],
    );
    await page.reload();
    const billing = row(page, "Unpaid invoice");
    await expect(billing).toContainText("Billing");
    await expect(billing).toContainText("Set by the billing service");
    await expect(page.getByText("Suspended", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Billing holds are managed by billing")).toBeVisible();
    // Only the operator hold can be changed here, and a suspended owner is not replaced.
    await expect(button(page, "Set hold").first()).toBeVisible();
    await expect(button(page, "Clear hold")).toHaveCount(0);
    await expect(button(page, "Propose owner")).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: "UI-ooro",
    aspect: "auth-forbidden",
    title: "Support and Auditor read an organization, and an Admin cannot request its deletion",
  },
  async ({ browser, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    for (const role of ["Admin", "Support", "Auditor"] as const) {
      await asOperator({ browser, request, endpoints }, role, async (page) => {
        await openOpsOrganization(page, project.name);
        await expect(page.getByText("Not requested", { exact: true })).toBeVisible();
        await expect(button(page, "Request deletion")).toHaveCount(0);
        const billing = page.getByText("Billing account", { exact: true });
        const actions = role === "Admin" ? 1 : 0;
        await expect(button(page, "Project actions")).toHaveCount(actions);
        await expect(button(page, "Propose owner")).toHaveCount(actions ? 2 : 0);
        await expect(button(page, "Set hold")).toHaveCount(actions ? 2 : 0);
        await expect(billing).toHaveCount(role === "Auditor" ? 0 : 1);
      });
    }
  },
);

zaytraTest(
  {
    ui: "UI-oorf",
    aspect: "error",
    title: "Ops explains a refused owner and a page that is older than the organization",
  },
  async ({ page, request, endpoints, context }) => {
    const { project } = await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    const stranger = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Owner");
    await openOpsOrganization(page, project.name);
    const dialog = page.getByRole("dialog");
    await button(page, "Propose owner").first().click();
    await dialog.getByLabel(/^Recipient user ID/).fill(stranger.user.id);
    await dialog.getByRole("button", { name: "Send proposal" }).click();
    await expect(dialog.getByTestId("form-error-transport")).toContainText("Operation rejected");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await button(page, "Leave").click();
    await expect(dialog).toHaveCount(0);

    // The second tab changes the organization first.
    const other = await context.newPage();
    await other.goto(page.url());
    await button(other, "Request deletion").click();
    await confirmAction(other, "Request deletion", project.name);
    await expect(button(other, "Restore")).toBeVisible();
    const confirm = page.getByRole("alertdialog");
    await button(page, "Request deletion").click();
    await confirm.getByRole("textbox").fill(project.name);
    await confirm.getByRole("button", { name: "Request deletion" }).click();
    await expect(confirm.getByText("ALREADY_PENDING")).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel" }).click();

    await page.reload();
    await expect(button(page, "Restore")).toBeVisible();
    await button(other, "Restore").click();
    await confirmAction(other, "Restore");
    await expect(button(other, "Request deletion")).toBeVisible();
    await button(page, "Restore").click();
    await confirm.getByRole("button", { name: "Restore" }).click();
    await expect(confirm.getByText("NOT_PENDING")).toBeVisible();
  },
);
