import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import {
  adminOrigin,
  completeProfile,
  confirmAction,
  observeGraphql,
  openOps,
  openOpsOrganization,
  opsOrigin,
  row,
  rowAction,
  signIn,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { memberSession, membership } from "../../../../fixtures/membership.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

async function submitHold(page: Page, action: "Set hold" | "Clear hold", reason: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/^Reason/).fill(reason);
  await dialog.getByRole("button", { name: action, exact: true }).click();
  await expect(dialog).toBeHidden();
}

zaytraTest(
  {
    ui: ["UI-oorg", "UI-ohld", "UI-oprj"],
    surfaces: [
      "ops:Query.organizationDirectory",
      "ops:Query.organizationStates",
      "ops:Query.projectStates",
      "ops:Mutation.setHold",
      "ops:Mutation.clearHold",
    ],
    aspect: "happy-path",
    title: "an operator holds and releases an organization and one of its projects",
  },
  async ({ page, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Admin");
    await openOpsOrganization(page, project.name);
    const dialog = page.getByRole("dialog");

    await page.getByRole("button", { name: "Set hold", exact: true }).first().click();
    await dialog.getByRole("button", { name: "Set hold", exact: true }).click();
    await expect(dialog.getByText("Enter a reason")).toBeVisible();
    await dialog.getByLabel(/^Reason/).fill("Reported by a@example.test");
    await dialog.getByRole("button", { name: "Set hold", exact: true }).click();
    await expect(dialog.getByText("Use one line without email addresses")).toBeVisible();
    await submitHold(page, "Set hold", "Spam reports");
    const hold = row(page, "Spam reports");
    await expect(hold).toContainText("Set");
    // The projects inherit the suspension.
    await expect(row(page, `/${project.name}/${project.name}`)).toContainText("Yes");
    await page.getByRole("button", { name: "Clear hold", exact: true }).first().click();
    await submitHold(page, "Clear hold", "Resolved");
    await expect(row(page, "Resolved")).toContainText("Cleared");

    await page.goto(opsOrigin + "/projects");
    const target = row(page, project.name);
    await rowAction(page, target, "Set hold");
    await submitHold(page, "Set hold", "Project check");
    await expect(target).toContainText("Suspended");
    await rowAction(page, target, "Clear hold");
    await submitHold(page, "Clear hold", "Done");
    await expect(target).toContainText("Active");
  },
);

zaytraTest(
  {
    ui: ["UI-oown", "UI-odel"],
    surfaces: [
      "ops:Mutation.initiateOwnership",
      "ops:Mutation.requestDeletion",
      "ops:Mutation.restoreTenant",
    ],
    aspect: "recovery",
    title: "an Owner proposes a new organization owner, requests a deletion and restores it",
  },
  async ({ page, request, endpoints }) => {
    const group = await membership(request, endpoints);
    const recipient = await recipientAccount(request, endpoints);
    await group.invite(recipient.email, "org", "admin");
    const handle = group.owner.project.name;
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Owner");
    await openOpsOrganization(page, handle);
    const dialog = page.getByRole("dialog");

    await page.getByRole("button", { name: "Propose owner", exact: true }).first().click();
    const send = dialog.getByRole("button", { name: "Send proposal" });
    await send.click();
    await expect(dialog.getByText("Enter the user ID of an active admin")).toBeVisible();
    await dialog.getByLabel(/^Recipient user ID/).fill(recipient.user.id);
    await send.click();
    await expect(page.getByText("Ownership proposal sent")).toBeVisible();

    await page.getByRole("button", { name: "Request deletion", exact: true }).click();
    await confirmAction(page, "Request deletion", handle);
    await expect(page.getByText(/Restorable until/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Propose owner" })).toHaveCount(0);
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    await confirmAction(page, "Restore");
    await expect(page.getByText("Not requested", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Request deletion", exact: true })).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-oinv",
    surface: "ops:Mutation.inviteOwner",
    aspect: "happy-path",
    title: "an operator invites an owner, who accepts the organization in the Admin",
  },
  async ({ page, request, endpoints, browser }) => {
    const invitee = await recipientAccount(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Owner");
    const handle = "invited-" + randomUUID().slice(0, 8);
    const dialog = page.getByRole("dialog");
    await page.getByRole("button", { name: "Invite owner" }).click();
    const send = dialog.getByRole("button", { name: "Send invitation" });
    await send.click();
    await expect(dialog.getByText("Enter a valid email")).toBeVisible();
    await dialog.getByLabel(/^Email/).fill(invitee.email);
    await dialog.getByLabel(/^Handle/).fill(handle);
    await dialog.getByLabel(/^Display name/).fill("Invited studio");
    await dialog.getByRole("combobox").click();
    await page.getByRole("option").first().click();
    await send.click();
    await expect(page.getByText(/^Invitation created\./)).toBeVisible();

    const context = observeGraphql(await browser.newContext());
    try {
      const admin = await context.newPage();
      await admin.goto(adminOrigin + "/sign-in?returnUrl=%2Fworkspace");
      await signIn(admin, invitee);
      await completeProfile(admin);
      await admin.getByRole("button", { name: "Accept ownership" }).click();
      await expect(admin.getByText("Ownership accepted.")).toBeVisible();
      await expect(row(admin, handle)).toBeVisible();
    } finally {
      await context.close();
    }
  },
);
