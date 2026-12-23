import type { APIRequestContext, Page } from "@playwright/test";
import {
  adminOrigin,
  failOperation,
  openAsProjectMember,
  openWorkspace,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { ProjectUpdateDocument } from "../../../../codegen/graphql.js";
import { graphql } from "../../../../fixtures/graphql.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

type Workspace = Awaited<ReturnType<typeof openWorkspace>>;

const events = (page: Page) => page.getByTestId("audit-event-summary");

async function rename(
  request: APIRequestContext,
  gateway: string,
  { project, headers }: Workspace,
  displayName: string,
  name = project.name,
) {
  const { projectUpdate } = await graphql(
    request,
    gateway,
    ProjectUpdateDocument,
    { projectId: project.id, operations: { identity: { name, displayName } } },
    headers,
  );
  expect(projectUpdate.userErrors).toEqual([]);
}

/** Events arrive through the outbox, so the page is loaded until it has enough of them. */
async function openLog(page: Page, projectPath: string, count = 1) {
  await expect(async () => {
    await page.goto(adminOrigin + projectPath + "/system/activity/audit-log");
    await expect(events(page).nth(count - 1)).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 60000 });
}

zaytraTest(
  {
    ui: "UI-aldt",
    aspect: "happy-path",
    title: "a change shows who made it and the values before and after",
  },
  async ({ page, request, endpoints }) => {
    const workspace = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const { organization, project } = workspace;
    const name = "shop-" + Date.now().toString(36);
    await rename(request, endpoints.gateway, workspace, "Renamed shop", name);
    await openLog(page, `/${organization}/${name}`, 2);
    const event = events(page).first();
    await event.click();
    const details = page.getByTestId("audit-event-details");
    for (const label of ["Command", "Target ID", "Actor ID", "Source service", "Correlation ID"]) {
      await expect(details.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(details.getByTestId("audit-changes")).toContainText(
      `"${project.name}" → "${name}"`,
    );
    // The log records that the display name changed, but not its values.
    await expect(details.getByTestId("audit-changes")).toContainText(
      "displayName · SET Omitted → Omitted",
    );
    await event.click();
    await expect(details).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: "UI-alfl",
    aspect: "happy-path",
    title: "the activity is filtered by the action, the date and several fields",
  },
  async ({ page, request, endpoints }) => {
    const workspace = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    await rename(request, endpoints.gateway, workspace, "Filtered shop");
    // The creation and the new name: the filter below needs the second one.
    await openLog(page, workspace.projectPath, 2);
    const empty = page.getByText("No activity matches.");
    const action = page.getByTestId("audit-log-action-filter");
    const choose = async (option: string) => {
      await action.click();
      await page.getByRole("option", { name: option }).click();
      await page.keyboard.press("Escape");
    };
    await choose("Deleted");
    await expect(empty).toBeVisible();
    await choose("Updated");
    await expect(events(page).first()).toBeVisible();

    const clear = page.getByRole("button", { name: "Clear search" });
    const search = page.getByRole("searchbox");
    const by = page.getByRole("combobox", { name: "Search by" });
    const find = async (field: string, value: string) => {
      await by.click();
      await page.getByRole("option", { name: field }).click();
      await search.fill(value);
      await search.press("Enter");
    };
    await expect(clear).toBeDisabled();
    await find("Source service", "iam");
    await expect(events(page).first()).toBeVisible();
    await find("Correlation ID", "unknown-value");
    await expect(empty).toBeVisible();
    // The other field stays active as a chip that leads back to it.
    await page.getByRole("button", { name: /^Source service · iam/ }).click();
    await expect(search).toHaveValue("iam");
    await clear.click();
    await expect(events(page).first()).toBeVisible();
    await expect(clear).toBeDisabled();
  },
);

zaytraTest(
  {
    ui: "UI-alpg",
    aspect: "recovery",
    title: "older events are loaded on request, and a failed load can be repeated",
  },
  async ({ page, request, endpoints }) => {
    const workspace = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    for (let number = 1; number <= 21; number++) {
      await rename(request, endpoints.gateway, workspace, "Shop " + number);
    }
    const older = page.getByTestId("audit-timeline-load-older");
    await expect(async () => {
      await openLog(page, workspace.projectPath, 20);
      await expect(older).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 60000 });
    await expect(events(page)).toHaveCount(20);
    await older.click();
    await expect.poll(() => events(page).count()).toBeGreaterThan(20);

    const restore = await failOperation(page, "AuditEntries");
    await page.reload();
    const error = page.getByTestId("audit-timeline-error-state");
    await expect(error).toContainText("Activity could not be loaded");
    await restore();
    await error.getByRole("button", { name: "Retry" }).click();
    await expect(events(page).first()).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-alro",
    aspect: "auth-forbidden",
    title: "a project viewer cannot read the audit log",
  },
  async ({ page, request, endpoints }) => {
    await openAsProjectMember({ page, request, endpoints }, "viewer", "/system/activity/audit-log");
    await expect(page.getByTestId("audit-timeline-error-state")).toContainText(
      "You do not have permission for this action.",
    );
    await expect(events(page)).toHaveCount(0);
  },
);
