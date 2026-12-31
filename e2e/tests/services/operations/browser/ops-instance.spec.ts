import {
  asOperator,
  changeAnswer,
  chooseFutureDate,
  failOperation,
  openOps,
  opsOrigin,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { query } from "../../../../fixtures/database.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: "UI-oisv",
    surfaces: [
      "ops:Query.instanceSettings",
      "ops:Query.instanceNotices",
      "ops:Mutation.updateInstanceSettings",
    ],
    aspect: "error",
    title: "settings that would lock users out or contradict each other are not saved",
  },
  async ({ page, request, endpoints }) => {
    const owner = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, owner, "Owner", "/settings");
    await expect(page.getByText("Installed on every runtime")).toBeVisible({ timeout: 60000 });
    const save = page.getByRole("button", { name: "Save settings" });
    const discard = page.getByRole("button", { name: "Discard" }).first();
    const method = (name: string) => page.getByRole("checkbox", { name: new RegExp("^" + name) });
    const choose = async (label: string, option: string) => {
      await page.getByLabel(label).click();
      await page.getByRole("option", { name: option, exact: true }).click();
    };
    await expect(save).toBeDisabled();
    await page.getByLabel(/^Installation name/).fill("n".repeat(101));
    await save.click();
    await expect(page.getByText("Use one line of at most 100 characters")).toBeVisible();
    await discard.click();

    for (const name of ["Email and password", "Email one-time code"]) {
      if (await method(name).isChecked()) {
        await method(name).click();
      }
    }
    await save.click();
    await expect(page.getByText("Keep email and password or email code on")).toBeVisible();
    // The second factor needs the password, so it takes the choice of the methods away.
    await method("Require MFA").click();
    await expect(method("Email and password")).toBeChecked();
    await expect(method("Email one-time code")).toBeDisabled();
    await discard.click();
    await expect(method("Require MFA")).not.toBeChecked();

    await choose("Session lifetime", "3 days");
    await choose("Refresh lifetime", "14 days");
    await save.click();
    await expect(
      page.getByText("The refresh lifetime cannot exceed the session lifetime"),
    ).toBeVisible();
    await discard.click();

    await choose("Default locale for new organizations", "German (de)");
    const restore = await failOperation(page, "UpdateInstanceSettings");
    await save.click();
    await expect(page.getByTestId("form-error-transport")).toBeVisible();
    await restore();
    await save.click();
    await expect(page.getByText("Settings saved; runtimes are applying them")).toBeVisible();
    await expect(page.getByText("Installed on every runtime")).toBeVisible({ timeout: 60000 });
    await page.reload();
    await expect(page.getByLabel("Default locale for new organizations")).toContainText("German");
  },
);

zaytraTest(
  {
    ui: "UI-oist",
    aspect: "error",
    title: "the page tells whether every runtime uses the saved settings",
  },
  async ({ page, request, endpoints }) => {
    const owner = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, owner, "Owner", "/profiles");
    let error: string | null = "Runtime refused the revision";
    await changeAnswer<{
      instanceSettings: {
        error: string | null;
        desired: { revision: number };
        installed: { revision: number };
      };
    }>(page, "InstanceSettings", ({ instanceSettings }) => {
      instanceSettings.error = error;
      instanceSettings.desired.revision = instanceSettings.installed.revision + 1;
    });
    await page.goto(opsOrigin + "/settings");
    await expect(page.getByText(/^Revision [0-9]+ was not installed$/)).toBeVisible();
    await expect(page.getByText("Runtime refused the revision")).toBeVisible();
    error = null;
    await page.reload();
    await expect(page.getByText(/^Applying revision [0-9]+$/)).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-oinl",
    surfaces: ["ops:Mutation.scheduleInstanceNotice", "ops:Mutation.setInstanceLimits"],
    aspect: "happy-path",
    title: "a notice is delivered at its time, and a limit without a value has none",
  },
  async ({ page, request, endpoints }) => {
    const owner = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, owner, "Owner", "/settings");
    const mode = page.getByLabel("Mode for iam.organizations", { exact: true });
    const value = page.getByLabel("Value for iam.organizations", { exact: true });
    const save = page.getByRole("button", { name: "Save limits" });
    await expect(mode).toContainText("Unlimited");
    await expect(value).toHaveCount(0);
    await expect(save).toBeDisabled();
    await mode.click();
    await page.getByRole("option", { name: "Hard" }).click();
    await value.fill("500");
    await value.blur();
    await save.click();
    await expect(page.getByText("Instance limits saved")).toBeVisible();

    await expect(page.getByText("No notice was scheduled.")).toBeVisible();
    const schedule = page.getByRole("button", { name: "Schedule notice" });
    await schedule.click();
    await expect(page.getByText("Choose a date")).toBeVisible();
    await expect(page.getByText("Enter the text")).toBeVisible();
    for (const subject of ["Due notice", "Failed notice"]) {
      await page.getByLabel(/^Subject/).fill(subject);
      await page.getByLabel(/^Text/).fill("The platform is upgraded.");
      await chooseFutureDate(page, "Send at, UTC");
      await schedule.click();
      await expect(row(page, subject)).toContainText("Scheduled");
      await expect(page.getByLabel(/^Subject/)).toHaveValue("");
    }
    const database = endpoints.databases.business;
    await query(
      database,
      `update operations.instance_notice set last_error='Transport refused'
       where subject='Failed notice'`,
    );
    await query(
      database,
      `update operations.instance_notice set send_at=now(),next_attempt_at=now()
       where subject='Due notice'`,
    );
    await expect(async () => {
      await page.reload();
      await expect(row(page, "Due notice")).toContainText("Accepted", { timeout: 3000 });
    }).toPass({ timeout: 90000 });
    await expect(row(page, "Failed notice")).toContainText("Failed: Transport refused");
  },
);

zaytraTest(
  {
    ui: "UI-oisr",
    aspect: "auth-forbidden",
    title: "only an Owner changes the installation, the other roles read its limits",
  },
  async ({ browser, request, endpoints }) => {
    for (const role of ["Admin", "Support", "Auditor"] as const) {
      await asOperator({ browser, request, endpoints }, role, async (page) => {
        await page.goto(opsOrigin + "/settings");
        await expect(row(page, "iam.organizationsPerUser")).toBeVisible();
        for (const name of [
          "Save settings",
          "Save maintenance",
          "Save limits",
          "Schedule notice",
          "Send test email",
        ]) {
          await expect(page.getByRole("button", { name })).toHaveCount(0);
        }
        await expect(page.getByText("Console extensions")).toBeVisible();
        await expect(page.getByText("No extension is installed.")).toHaveCount(
          role === "Auditor" ? 1 : 0,
        );
      });
    }
  },
);
