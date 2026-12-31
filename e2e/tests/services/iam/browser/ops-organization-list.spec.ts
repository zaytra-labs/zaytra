import { randomUUID } from "node:crypto";
import {
  asOperator,
  failOperation,
  openOps,
  opsOrigin,
  row,
  rowAction,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { query } from "../../../../fixtures/database.js";
import { memberSession } from "../../../../fixtures/membership.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const search = "Search handle, name or owner ID";

zaytraTest(
  {
    ui: "UI-oosr",
    aspect: "happy-path",
    title: "an operator finds an organization by its handle, name and owner and sees its state",
  },
  async ({ page, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    const name = "Findable " + randomUUID().slice(0, 8);
    await query(
      endpoints.databases.business,
      "update iam.organization set display_name=$2 where name=$1",
      [project.name, name],
    );
    await openOps(page, endpoints.databases.business, operator, "Owner");
    const field = page.getByPlaceholder(search);
    const target = row(page, "/" + project.name);
    await field.fill(name);
    await expect(target).toContainText("Active");
    await expect(page.getByText("1 organization loaded")).toBeVisible();
    const owner = await target.getByRole("cell").nth(1).innerText();
    await field.fill(owner);
    await expect(target).toContainText(name);
    await field.fill("no-such-organization");
    await expect(page.getByText("No organization matches.")).toBeVisible();

    await field.fill(project.name);
    await rowAction(page, target, "Set hold");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(`Set hold on ${name}?`)).toBeVisible();
    await dialog.getByLabel(/^Reason/).fill("List check");
    await dialog.getByRole("button", { name: "Set hold", exact: true }).click();
    await expect(page.getByText("Hold set")).toBeVisible();
    await expect(target).toContainText("Suspended");
    await expect(target).toContainText("Operator hold");
    await rowAction(page, target, "Clear hold");
    await dialog.getByLabel(/^Reason/).fill("List check is over");
    await dialog.getByRole("button", { name: "Clear hold", exact: true }).click();
    await expect(page.getByText("Hold cleared")).toBeVisible();

    await rowAction(page, target, "Request deletion");
    const confirm = page.getByRole("alertdialog");
    await confirm.getByRole("textbox").fill(project.name);
    await confirm.getByRole("button", { name: "Request deletion" }).click();
    await expect(target).toContainText("Pending deletion");
    await expect(target).toContainText("Restorable until then");
    await rowAction(page, target, "Open");
    await expect(page.getByTestId("page-title")).toHaveText(name);
  },
);

zaytraTest(
  {
    ui: "UI-oorl",
    aspect: "auth-forbidden",
    title: "the actions of an organization follow the role of the operator",
  },
  async ({ browser, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    for (const [role, actions] of [
      ["Owner", ["Open", "Set hold", "Propose owner", "Request deletion"]],
      ["Admin", ["Open", "Set hold", "Propose owner"]],
      ["Support", ["Open"]],
      ["Auditor", ["Open"]],
    ] as const) {
      await asOperator({ browser, request, endpoints }, role, async (page) => {
        await page.getByPlaceholder(search).fill(project.name);
        const target = row(page, "/" + project.name);
        await target.getByRole("button", { name: "Organization actions" }).click();
        await expect(page.getByRole("menuitem")).toHaveText([...actions]);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("button", { name: "Invite owner" })).toHaveCount(
          role === "Owner" || role === "Admin" ? 1 : 0,
        );
      });
    }
  },
);

zaytraTest(
  {
    ui: "UI-ooiv",
    aspect: "error",
    title: "an owner invitation is checked, waits in the list and disappears when it expires",
  },
  async ({ page, request, endpoints }) => {
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Admin");
    const dialog = page.getByRole("dialog");
    const invite = page.getByRole("button", { name: "Invite owner" });
    await invite.click();
    const send = dialog.getByRole("button", { name: "Send invitation" });
    await send.click();
    for (const error of [
      "Enter a valid email",
      "3 to 64 lowercase letters, digits and hyphens, not at either end",
      "Enter a display name",
      "Choose a profile",
    ]) {
      await expect(dialog.getByText(error)).toBeVisible();
    }
    const handle = "waiting-" + randomUUID().slice(0, 8);
    await dialog.getByLabel(/^Email/).fill("owner-" + handle + "@example.test");
    await dialog.getByLabel(/^Handle/).fill(handle.toUpperCase());
    await expect(dialog.getByLabel(/^Handle/)).toHaveValue(handle);
    await dialog.getByLabel(/^Display name/).fill("Waiting studio");
    await dialog.getByRole("combobox").click();
    await page.getByRole("option").first().click();
    // An open list would take the key instead of the window.
    await expect(page.getByRole("listbox")).toHaveCount(0);

    await page.keyboard.press("Escape");
    const leave = page.getByRole("alertdialog");
    await expect(leave.getByRole("heading", { name: "Unsaved changes" })).toBeVisible();
    await leave.getByRole("button", { name: "Stay" }).click();
    const restore = await failOperation(page, "InviteOwner");
    await send.click();
    await expect(dialog.getByTestId("form-error-transport")).toBeVisible();
    await restore();
    await send.click();
    await expect(page.getByText(/^Invitation created\./)).toBeVisible();

    await page.getByPlaceholder(search).fill(handle);
    const invited = row(page, "/" + handle);
    await expect(invited).toContainText("Invited");
    await expect(invited.getByRole("link")).toHaveCount(0);
    await expect(invited.getByRole("button")).toHaveCount(0);
    await query(
      endpoints.databases.business,
      "update iam.owner_invitation set expires_at=now()-interval '1 minute' where handle=$1",
      [handle],
    );
    await page.reload();
    await page.getByPlaceholder(search).fill(handle);
    await expect(page.getByText("No organization matches.")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-oole",
    aspect: "recovery",
    title: "an organization list that did not load can be loaded again",
  },
  async ({ page, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Support", "/profiles");
    const restore = await failOperation(page, "OrganizationDirectory");
    await page.goto(opsOrigin + "/organizations");
    await expect(page.getByTestId("error-state")).toContainText("Failed to load data");
    await restore();
    await page.getByTestId("error-state-retry").click();
    await page.getByPlaceholder(search).fill(project.name);
    await expect(row(page, "/" + project.name)).toBeVisible();
  },
);
