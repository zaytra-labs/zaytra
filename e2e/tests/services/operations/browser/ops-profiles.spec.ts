import { randomUUID } from "node:crypto";
import {
  chooseFutureDate,
  confirmAction,
  openOps,
  openOpsOrganization,
  opsOrigin,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { memberSession } from "../../../../fixtures/membership.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: ["UI-opro", "UI-oped", "UI-olim"],
    surface: "ops:Mutation.retrySnapshots",
    aspect: "happy-path",
    title: "an operator publishes a technical profile and changes the limits of an organization",
  },
  async ({ page, request, endpoints }) => {
    const { project } = await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Owner", "/profiles");
    const dialog = page.getByRole("dialog");
    const code = "browser-" + randomUUID().slice(0, 8);

    await page.getByRole("button", { name: "New profile" }).first().click();
    const create = dialog.getByRole("button", { name: "Create draft" });
    await dialog.getByLabel(/^Code/).fill("1st");
    await create.click();
    await expect(dialog.getByText(/^Start with a letter/)).toBeVisible();
    await dialog.getByLabel(/^Code/).fill(code);
    await create.click();
    await expect(dialog).toBeHidden();
    await page.goto(opsOrigin + "/profiles/" + code);

    const hard = async (value: string) => {
      await page.getByLabel("Mode for iam.members").click();
      await page.getByRole("option", { name: "Hard" }).click();
      await page.getByLabel("Value for iam.members").fill(value);
      await page.getByLabel("Value for iam.members").blur();
    };
    await hard("25");
    // Only a saved draft can be published.
    const publish = page.getByRole("button", { name: "Publish v1" });
    await expect(publish).toBeDisabled();
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    await publish.click();
    await confirmAction(page, "Publish v1");
    await expect(page.getByText("The draft matches v1.")).toBeVisible();
    await page.goto(opsOrigin + "/profiles");
    await expect(page.getByText(code).first()).toBeVisible();

    await openOpsOrganization(page, project.name);
    await page.getByRole("link", { name: "Limits and usage" }).click();
    await hard("40");
    const apply = page.getByRole("button", { name: "Apply changes" });
    await apply.click();
    await expect(page.getByText("Enter a reason")).toBeVisible();
    await page.getByLabel(/^Reason/).fill("Contract 12");
    await apply.click();
    await confirmAction(page, "Apply");
    await expect(page.getByText("Change accepted").first()).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Value for iam.members")).toHaveValue("40");

    await page.locator("#ops-assign-profile").click();
    await page.getByRole("option", { name: new RegExp(code) }).click();
    await page.getByLabel(/^Reason/).fill("Upgrade");
    await page.getByLabel("Takes effect").click();
    await page.getByRole("option", { name: "On a date" }).click();
    await apply.click();
    await expect(page.getByText("Choose a date")).toBeVisible();
    await chooseFutureDate(page, "Date and time, UTC");
    await apply.click();
    await confirmAction(page, "Apply");
    await expect(page.getByText("Nothing is scheduled.")).toHaveCount(0);
    await page.getByRole("button", { name: "Retry delivery" }).click();
    await expect(page.getByText("Delivery retried")).toBeVisible();
    await expect(row(page, "iam.members").first()).toBeVisible();
  },
);
