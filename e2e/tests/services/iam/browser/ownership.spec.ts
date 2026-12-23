import {
  ageSessions,
  failOperation,
  observeGraphql,
  openAdmin,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { query } from "../../../../fixtures/database.js";
import { membership } from "../../../../fixtures/membership.js";
import { proposeTo, recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: "UI-owpr",
    aspect: "auth-forbidden",
    title: "a verified owner proposes the transfer, and an unverified one is refused",
  },
  async ({ page, request, endpoints }) => {
    const group = await membership(request, endpoints);
    const recipient = await recipientAccount(request, endpoints);
    await group.invite(recipient.email, "org", "admin");
    await openAdmin(page, group.owner.account, "/workspace/" + group.owner.project.name);
    await expect(
      page.getByText(/^Only an owner with a verified email address can delete/),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete", exact: true })).toBeDisabled();

    const open = page.getByRole("button", { name: "Send proposal" }).first();
    const dialog = page.getByRole("dialog");
    const send = dialog.getByRole("button", { name: "Send proposal" });
    await open.click();
    await expect(send).toBeDisabled();
    await dialog.getByRole("combobox").click();
    // The owner is not offered as a recipient.
    await expect(page.getByRole("option")).toHaveCount(1);
    await page.getByRole("option", { name: recipient.email }).click();
    await send.click();
    await expect(page.getByText("Only the verified owner can send this proposal.")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);

    await query(
      endpoints.databases.business,
      "update iam.auth_user set email_verified=true where email=$1",
      [group.owner.account.email],
    );
    const restore = await failOperation(page, "ProposeOwnership");
    await open.click();
    await dialog.getByRole("combobox").click();
    await page.getByRole("option", { name: recipient.email }).click();
    await send.click();
    await expect(
      page.getByText("The proposal could not be confirmed. Retry with the same recipient."),
    ).toBeVisible();
    await restore();
    await send.click();
    await expect(
      page.getByText("Proposal sent. The recipient must sign in again to accept."),
    ).toBeVisible();
    await expect(dialog).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: "UI-owac",
    aspect: "recovery",
    title: "an acceptance needs a fresh sign-in and can be repeated after a lost answer",
  },
  async ({ page, request, endpoints, browser }) => {
    const group = await membership(request, endpoints);
    const recipient = await recipientAccount(request, endpoints);
    await proposeTo(request, endpoints, group, recipient);
    const path = "/workspace/" + group.owner.project.name;
    await openAdmin(page, recipient, path);
    const accept = page.getByRole("button", { name: "Accept ownership" });
    await ageSessions(endpoints.databases.business, recipient.email);
    await accept.click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Sign in again before accepting this proposal." }),
    ).toBeVisible();
    await query(
      endpoints.databases.business,
      `update iam.auth_session set created_at=now()
       where user_id=(select id from iam.auth_user where email=$1)`,
      [recipient.email],
    );
    const restore = await failOperation(page, "AcceptOwnership");
    await accept.click();
    await expect(
      page.getByText("The outcome is unknown. Retry this offer to recover the result."),
    ).toBeVisible();
    await restore();
    await accept.click();
    await expect(page.getByText("Ownership accepted.")).toBeVisible();
    await expect(accept).toHaveCount(0);

    // The previous owner keeps the administrator role only.
    const context = observeGraphql(await browser.newContext());
    try {
      const previous = await context.newPage();
      await openAdmin(previous, group.owner.account, path);
      await expect(previous.getByText("Team Members")).toBeVisible();
      await expect(previous.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
      await expect(previous.getByRole("button", { name: "Send proposal" })).toHaveCount(0);
    } finally {
      await context.close();
    }
  },
);
