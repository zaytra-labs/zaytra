import type { Page } from "@playwright/test";
import {
  asOperator,
  changeAnswer,
  failOperation,
  openOps,
  opsOrigin,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { memberSession } from "../../../../fixtures/membership.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const operation = "iam.organizationCreate";

async function openRun(page: Page) {
  await page.goto(opsOrigin + "/runs");
  await page.getByLabel("Operation", { exact: true }).fill(operation);
  const link = row(page, operation).first().getByRole("link");
  const id = (await link.getAttribute("title"))!;
  await link.click();
  await expect(page).toHaveURL(opsOrigin + "/runs/" + encodeURIComponent(id));
  return id;
}

zaytraTest(
  {
    ui: "UI-ohdp",
    aspect: "error",
    title: "the health page shows dependencies and runtimes and warns about a lost executor",
  },
  async ({ page, request, endpoints }) => {
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Auditor", "/health");
    for (const name of ["PostgreSQL (workflows)", "Redis (cache)", "S3 (Media)"]) {
      await expect(page.getByText(name, { exact: true })).toBeVisible();
    }
    await expect(page.getByText(/^[0-9.]+ ms latency · checked /).first()).toBeVisible();
    await expect(page.getByText(/^[0-9]+ connected$/).first()).toBeVisible();
    await expect(page.getByText(/executors? (is|are) stale$/)).toHaveCount(0);

    let lost = "";
    await changeAnswer<{ executors: { id: string; stale: boolean; lastHeartbeatAt: string }[] }>(
      page,
      "Executors",
      ({ executors }) => {
        lost = executors[0].id;
        executors[0].stale = true;
        executors[0].lastHeartbeatAt = new Date(Date.now() - 300_000).toISOString();
      },
    );
    await changeAnswer<{ dependencyHealth: { state: string }[] }>(
      page,
      "DependencyHealth",
      ({ dependencyHealth }) => {
        dependencyHealth[0].state = "UNAVAILABLE";
      },
    );
    await page.getByRole("button", { name: "Refresh", exact: true }).last().click();
    await expect(page.getByText("1 executor is stale")).toBeVisible();
    await expect(page.getByText(/has not sent a heartbeat for 5 min\./)).toContainText(lost);
    await expect(page.getByText("Unavailable", { exact: true })).toBeVisible();
    await expect(page.getByText(/^1 of [0-9]+ stale$/)).toBeVisible();

    await failOperation(page, "Topology");
    await page.reload();
    await expect(page.getByTestId("error-state")).toContainText("Failed to load data");
  },
);

zaytraTest(
  {
    ui: "UI-orfl",
    aspect: "error",
    title: "runs are found by ID and status, and an ID of another kind is refused",
  },
  async ({ page, request, endpoints }) => {
    await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Support", "/runs");
    const id = await openRun(page);
    await page.goto(opsOrigin + "/runs");
    const field = page.getByLabel("Run ID", { exact: true });
    await field.fill(id);
    await expect(page.getByText("1 run loaded")).toBeVisible();
    await page.getByLabel("Status", { exact: true }).click();
    await page.getByRole("option", { name: "Success" }).click();
    await expect(row(page, operation)).toContainText("Success");
    await field.fill("malformed");
    await expect(page.getByTestId("error-state")).toContainText("Failed to load data");
    await field.fill("");
    await expect(row(page, "Success").first()).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByLabel("Status", { exact: true })).toContainText("Any status");
  },
);

zaytraTest(
  {
    ui: "UI-orpl",
    aspect: "auth-forbidden",
    title: "a disclosed payload leaves with the page, and only Owner and Admin can read it",
  },
  async ({ browser, page, request, endpoints }) => {
    await memberSession(request, endpoints);
    const operator = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, operator, "Admin", "/runs");
    await openRun(page);
    for (const label of ["Status", "Attempts", "Started", "Updated"]) {
      await expect(page.getByText(label, { exact: true })).toBeVisible();
    }
    const dialog = page.getByRole("dialog");
    const disclose = page.getByRole("button", { name: "Disclose payload" });
    await disclose.click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText("The payload is not disclosed.")).toBeVisible();
    await disclose.click();
    await dialog.getByLabel(/^Reason/).fill("Ticket 12");
    await dialog.getByRole("button", { name: "Disclose", exact: true }).click();
    await expect(page.getByText(/^input: /)).toBeVisible();
    await page.reload();
    await expect(page.getByText("The payload is not disclosed.")).toBeVisible();

    for (const role of ["Support", "Auditor"] as const) {
      await asOperator({ browser, request, endpoints }, role, async (reader) => {
        await openRun(reader);
        await expect(reader.getByText("The payload is not disclosed.")).toBeVisible();
        await expect(reader.getByRole("button", { name: "Disclose payload" })).toHaveCount(0);
      });
    }
  },
);
