import {
  adminOrigin,
  asOperator,
  completeProfile,
  enrollFactor,
  field,
  opsOrigin,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: "UI-mfad",
    aspect: "happy-path",
    title: "a user sets up the second factor that the installation requires and cannot remove it",
  },
  async ({ browser, page, request, endpoints }) => {
    const account = await recipientAccount(request, endpoints);
    await asOperator({ browser, request, endpoints }, "Owner", async (ops) => {
      await ops.goto(opsOrigin + "/settings");
      await ops.getByRole("checkbox", { name: /^Require MFA/ }).click();
      await ops.getByRole("button", { name: "Save settings" }).click();
      // The requirement also ends this session, so the change is awaited on the Ops sign-in page.
      await expect(async () => {
        await ops.goto(opsOrigin + "/settings");
        await expect(field(ops, "emailAddress")).toBeVisible({ timeout: 3000 });
      }).toPass({ timeout: 60000 });
    });
    await page.goto(adminOrigin + "/sign-in?returnUrl=%2Fprofile");
    await enrollFactor(page, account);
    await completeProfile(page);
    await expect(
      page.getByText("Two-factor authentication is enabled and required for this installation."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Disable 2FA" })).toHaveCount(0);
  },
);
