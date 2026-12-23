import {
  composeGlobalId,
  GLOBAL_ID_NAMESPACE,
  registerGlobalIdTypes,
} from "@zaytra/graphql-global-id";
import { openOps, opsOrigin, row, useAdminBrowser } from "../../../../fixtures/admin-browser.js";
import { memberSession } from "../../../../fixtures/membership.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    sc: "SC-wi11",
    ui: ["UI-orun", "UI-odsc", "UI-ohlt"],
    surfaces: [
      "ops:Query.dependencyHealth",
      "ops:Query.topology",
      "ops:Query.executors",
      "ops:Query.runs",
      "ops:Query.auditedPayload",
    ],
    aspect: "happy-path",
    title: "an Owner observes the platform health, filters workflow runs and discloses a payload",
  },
  async ({ page, request, endpoints }) => {
    // Creating an organization and a project leaves completed runs.
    await memberSession(request, endpoints);
    const owner = await recipientAccount(request, endpoints);
    await openOps(page, endpoints.databases.business, owner, "Owner", "/health");
    await expect(page.getByText("Executors", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Refresh", exact: true }).last().click();
    await expect(page.getByText(/^Updated /)).toBeVisible();

    await page.goto(opsOrigin + "/runs");
    const runs = row(page, "iam.organizationCreate");
    await page.getByLabel("Operation", { exact: true }).fill("iam.organizationCreate");
    await expect(runs.first()).toBeVisible();
    await page.getByLabel("Status", { exact: true }).click();
    await page.getByRole("option", { name: "Error" }).click();
    await expect(page.getByText("No retained run matches.")).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.getByLabel("Operation", { exact: true }).fill("iam.organizationCreate");
    await runs.first().getByRole("link").first().click();

    await expect(page.getByText("Runs cannot be resumed or cancelled here")).toBeVisible();
    await expect(page.getByText("The payload is not disclosed.")).toBeVisible();
    await page.getByRole("button", { name: "Disclose payload" }).click();
    const dialog = page.getByRole("dialog");
    const disclose = dialog.getByRole("button", { name: "Disclose", exact: true });
    await disclose.click();
    await expect(dialog.getByText("Enter a reason")).toBeVisible();
    await dialog.getByLabel(/^Reason/).fill("Ticket 4821");
    await disclose.click();
    await expect(page.getByText(/^Disclosed .*Ticket 4821/)).toBeVisible();

    // The ID is well-formed, so the page looks for the run and does not find it.
    registerGlobalIdTypes({ WorkflowRun: 1206 });
    const absent = composeGlobalId(GLOBAL_ID_NAMESPACE, "WorkflowRun", "1-" + "0".repeat(64));
    await page.goto(opsOrigin + "/runs/" + absent);
    await expect(page.getByText("This run is not retained.")).toBeVisible();
  },
);
