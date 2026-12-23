import {
  confirmAction,
  openFiles,
  png,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

zaytraTest(
  {
    ui: ["UI-flup", "UI-file", "UI-fprv", "UI-fltr"],
    aspect: "happy-path",
    title: "a user uploads, previews, filters and removes project files",
  },
  async ({ page, request, endpoints }) => {
    await openFiles({ page, request, endpoints });
    await expect(page.getByText("No files yet")).toBeVisible();
    const dialog = page.getByRole("dialog");
    const rows = page.locator(".ag-center-cols-container [role=row]");

    await page.getByRole("button", { name: "Upload", exact: true }).first().click();
    await dialog.getByTestId("upload-media-url-tab").click();
    await dialog.getByLabel(/one per line/).fill("not a link");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText(/Invalid URL/)).toBeVisible();
    await dialog.getByLabel(/one per line/).fill("");
    await dialog.getByTestId("upload-media-upload-tab").click();
    await dialog
      .getByTestId("upload-media-file-dragger")
      .locator('input[type="file"]')
      .setInputFiles([png("first.png"), png("second.png"), png("third.png")]);
    await expect(rows).toHaveCount(3, { timeout: 30000 });
    await expect(dialog).toBeHidden();

    await page.locator('[row-index="0"]').getByText(/\.png/).first().click();
    await expect(dialog.getByRole("button", { name: "Zoom in" })).toBeVisible();
    await dialog.getByRole("button", { name: "Next" }).click();
    await dialog.getByRole("button", { name: "Close preview" }).click();
    await expect(dialog).toBeHidden();

    const filter = async (value: string) => {
      await page.getByRole("button", { name: "Add filter" }).click();
      await page.getByTestId("filter-option-mediaType").click();
      await page.keyboard.type(value);
      await page.keyboard.press("Enter");
    };
    await filter("video");
    await expect(page.getByText("No matching files")).toBeVisible();
    await page.getByTestId("filter-badge-remove-mediaType").click();
    await expect(rows).toHaveCount(3);
    await filter("image");
    await expect(page.getByTestId("filter-badge-mediaType")).toBeVisible();
    await expect(rows).toHaveCount(3);
    await page.getByTestId("filter-badge-remove-mediaType").click();

    await page.locator('[data-testid^="entity-actions-"]').first().click();
    await page.getByRole("menuitem", { name: "Remove" }).click();
    await confirmAction(page, "Remove");
    await expect(rows).toHaveCount(2);

    for (const checkbox of await page.locator(".ag-row").getByRole("checkbox").all()) {
      await checkbox.check();
    }
    await page.locator('[data-testid^="selection-panel-action-"]').first().click();
    await confirmAction(page, "Remove");
    await expect(page.getByText("No files yet")).toBeVisible();
  },
);
