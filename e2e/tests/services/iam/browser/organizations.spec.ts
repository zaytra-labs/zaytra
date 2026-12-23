import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import {
  adminOrigin,
  failOperation,
  observeGraphql,
  openAdmin,
  openWorkspace,
  png,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { recipientAccount } from "../../../../fixtures/ownership.js";
import { storageReady } from "../../../../fixtures/storage.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const createButton = (page: Page) => page.getByTestId("data-layout-create-button");

zaytraTest(
  {
    ui: "UI-orgl",
    aspect: "recovery",
    title: "the organization list is empty for a new user and can be loaded again after a failure",
  },
  async ({ page, request, endpoints }) => {
    const account = await recipientAccount(request, endpoints);
    await openAdmin(page, account, "/workspace");
    await expect(page.getByText("Manage your organizations and teams.")).toBeVisible();
    await expect(page.getByText("No organizations found")).toBeVisible();

    const handle = "list-" + randomUUID();
    await createButton(page).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator('input[name="displayName"]').fill("Listed studio");
    await dialog.locator('input[name="name"]').fill(handle);
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByText("Organization created successfully")).toBeVisible();
    await expect(page.getByText("No projects found")).toBeVisible();

    const restore = await failOperation(page, "Organizations");
    await page.goto(adminOrigin + "/workspace");
    await expect(page.getByTestId("organizations-error")).toBeVisible();
    await restore();
    await page.getByTestId("organizations-error-retry").click();
    await row(page, handle).click();
    await expect(page).toHaveURL(adminOrigin + "/workspace/" + handle);
  },
);

zaytraTest(
  {
    ui: "UI-orgv",
    aspect: "error",
    title: "the window of a new organization fills the slug and explains every refusal",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    await createButton(page).click();
    const dialog = page.getByRole("dialog");
    const name = dialog.locator('input[name="displayName"]');
    const slug = dialog.locator('input[name="name"]');
    const create = dialog.getByRole("button", { name: "Create", exact: true });
    await name.fill("Two Words");
    await expect(slug).toHaveValue("two-words");
    await slug.fill("chosen");
    await name.fill("A");
    // A slug typed by hand is not replaced any more.
    await expect(slug).toHaveValue("chosen");
    await create.click();
    await expect(dialog.getByText("Name must be at least 2 characters")).toBeVisible();
    await name.fill("Another studio");
    await slug.fill("");
    await create.click();
    await expect(dialog.getByText("Slug is required")).toBeVisible();
    await slug.fill("ab");
    await create.click();
    await expect(dialog.getByText("Slug must be at least 3 characters")).toBeVisible();
    await slug.fill(organization);
    await create.click();
    await expect(dialog.getByText("Organization with this name already exists")).toBeVisible();
    await expect(page).toHaveURL(adminOrigin + "/workspace");
  },
);

zaytraTest(
  {
    ui: "UI-orgh",
    aspect: "happy-path",
    title: "the organization page shows its numbers, its limits and a link to copy",
  },
  async ({ page, context, request, endpoints }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: adminOrigin });
    const { organization } = await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    await expect(page.getByText(/^Created /)).toBeVisible();
    // Services report the usage of a new organization a little later, and the page reads it once.
    await expect(async () => {
      await page.reload();
      await expect(page.getByText(/^Projects · 1 of 5 used · 0 reserved · Current/)).toBeVisible();
    }).toPass({ timeout: 60000 });
    await expect(page.getByText(/^Members · 1 of Unlimited used/)).toBeVisible();
    await expect(page.getByText(/^Largest file · /)).toBeVisible();
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    await page.getByRole("button", { name: "Copy URL" }).click();
    await expect.poll(clipboard).toBe(adminOrigin + "/workspace/" + organization);

    const restoreCapacity = await failOperation(page, "WorkspaceCapacity");
    await page.reload();
    await expect(page.getByText("Capacity could not be loaded.")).toBeVisible();
    await restoreCapacity();

    const restoreOrganization = await failOperation(page, "Organization");
    await page.reload();
    await expect(page.getByText("Failed to load data").first()).toBeVisible();
    await restoreOrganization();
    await page.getByRole("button", { name: "Retry" }).first().click();
    await expect(page.getByRole("heading", { name: "Migration" })).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-orgs",
    aspect: "error",
    title: "the owner moves an organization to a free address and cannot take a used one",
  },
  async ({ page, request, endpoints }) => {
    const other = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const handle = "moved-" + randomUUID();
    await createButton(page).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator('input[name="displayName"]').fill("Moving studio");
    await dialog.locator('input[name="name"]').fill(handle);
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Moving studio" })).toBeVisible();

    await page.getByRole("button", { name: "Edit", exact: true }).last().click();
    await expect(dialog.getByText("Changing slug will break existing links")).toBeVisible();
    const slug = dialog.locator('input[name="slug"]');
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    for (const [value, message] of [
      ["", "Slug is required"],
      ["ab", "Slug must be at least 3 characters"],
      ["a".repeat(65), "Slug must be at most 64 characters"],
      [other.organization, "Organization name is already in use"],
    ]) {
      await slug.fill(value);
      await save.click();
      await expect(dialog.getByText(message)).toBeVisible();
    }
    await slug.fill(handle + "-2");
    await save.click();
    await expect(page.getByText("Organization updated successfully")).toBeVisible();
    await expect(page).toHaveURL(adminOrigin + "/workspace/" + handle + "-2");
    await page.goto(adminOrigin + "/workspace/" + handle);
    await expect(page.getByText("Organization not found")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-orgi",
    aspect: "happy-path",
    title: "the owner crops, saves and removes the organization logo",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    const edit = page.getByRole("button", { name: "Edit", exact: true });
    const save = page.getByTestId("submit-workspace-edit-organization-form-button");
    const crop = page.getByRole("dialog").filter({ hasText: "Crop Logo" }).last();
    const choose = async (action: "Apply" | "Cancel") => {
      const chooser = page.waitForEvent("filechooser");
      await page.getByTestId("edit-organization-logo-upload-button").click();
      await (await chooser).setFiles(png("logo.png", 256));
      await expect(page.getByText("Crop Logo")).toBeVisible();
      await crop.getByRole("button", { name: action, exact: true }).click();
      await expect(page.getByText("Crop Logo")).toHaveCount(0);
    };
    await storageReady(endpoints.databases.business, organization);
    await edit.last().click();
    await choose("Cancel");
    await expect(save).toBeDisabled();
    await choose("Apply");
    await expect(page.getByTestId("edit-organization-logo-preview")).toBeVisible();
    await expect(page.getByRole("button", { name: "Change Logo" })).toBeVisible();
    await save.click();
    await expect(edit.first().locator("img")).toBeVisible();

    // The logo itself opens the same window.
    await edit.first().click();
    await page.getByTestId("edit-organization-logo-remove-button").click();
    await save.click();
    await expect(edit.first().locator("img")).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: "UI-orgx",
    aspect: "auth-forbidden",
    title: "the deletion window names the consequences and accepts only the exact handle",
  },
  async ({ page, request, endpoints }) => {
    const { organization } = await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const dialog = page.getByRole("dialog");
    for (const text of [
      "End tenant access immediately",
      "Keep projects and media recoverable for 30 days",
      "Keep the organization handle reserved",
      "Contact an operator within 30 days to restore this organization.",
    ]) {
      await expect(dialog.getByText(text)).toBeVisible();
    }
    const remove = dialog.getByRole("button", { name: "Delete", exact: true });
    await dialog.getByRole("textbox").fill(organization + "x");
    await expect(remove).toBeDisabled();
    await dialog.getByRole("textbox").fill(organization);
    await remove.click();
    await expect(page.getByText("Organization scheduled for deletion")).toBeVisible();

    // The handle stays reserved while the organization can be restored.
    await createButton(page).click();
    await dialog.locator('input[name="displayName"]').fill("Second try");
    await dialog.locator('input[name="name"]').fill(organization);
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(dialog.getByText("Organization with this name already exists")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-orgq",
    aspect: "error",
    title: "a user who owns five organizations cannot create another one",
  },
  async ({ page, request, endpoints }) => {
    await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const dialog = page.getByRole("dialog");
    const create = async () => {
      await page.goto(adminOrigin + "/workspace");
      await createButton(page).click();
      const handle = "full-" + randomUUID();
      await dialog.locator('input[name="displayName"]').fill("Full studio");
      await dialog.locator('input[name="name"]').fill(handle);
      await dialog.getByRole("button", { name: "Create", exact: true }).click();
      return handle;
    };
    for (let owned = 1; owned < 5; owned++) {
      const handle = await create();
      await expect(page).toHaveURL(adminOrigin + "/workspace/" + handle);
    }
    await create();
    await expect(dialog.getByText("Organization admission failed")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-orgb",
    aspect: "auth-forbidden",
    title: "only the owner sees the billing tab of an installation without payments",
  },
  async ({ page, request, endpoints, browser }) => {
    const { organization } = await openWorkspace(
      { page, request, endpoints },
      (names) => "/workspace/" + names.organization,
    );
    await page.getByRole("tab", { name: "Plan & Billing" }).click();
    await expect(
      page.getByText("Payments are not configured for this installation."),
    ).toBeVisible();

    const member = await recipientAccount(request, endpoints);
    await page.getByRole("tab", { name: "Organization" }).click();
    await page.getByRole("button", { name: "Add member" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator('input[name="email"]').fill(member.email);
    await dialog.getByRole("radio", { name: /^Administrator/ }).click();
    await dialog.getByTestId("submit-workspace-invite-member-form-button").click();
    await expect(row(page, member.email)).toContainText("Administrator");

    const context = observeGraphql(await browser.newContext());
    try {
      const other = await context.newPage();
      await openAdmin(other, member, "/workspace/" + organization);
      await expect(other.getByText("Team Members")).toBeVisible();
      await expect(other.getByRole("tab", { name: "Plan & Billing" })).toHaveCount(0);
      await expect(other.getByRole("button", { name: "Send proposal" })).toHaveCount(0);
    } finally {
      await context.close();
    }
  },
);
