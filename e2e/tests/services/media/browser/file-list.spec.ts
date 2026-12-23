import type { Page } from "@playwright/test";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  adminOrigin,
  confirmAction,
  failOperation,
  openAsProjectMember,
  openFiles,
  openWorkspace,
  png,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { query } from "../../../../fixtures/database.js";
import { storageReady } from "../../../../fixtures/storage.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const rows = (page: Page) => page.locator(".ag-center-cols-container [role=row]");
const file = (page: Page, name: string) => rows(page).filter({ hasText: name });

async function upload(page: Page, ...names: string[]) {
  await page.getByRole("button", { name: "Upload", exact: true }).first().click();
  await page
    .getByTestId("upload-media-file-dragger")
    .locator('input[type="file"]')
    .setInputFiles(names.map((name, index) => png(name, 32 + index)));
  await expect(rows(page)).toHaveCount(names.length, { timeout: 30000 });
}

/** Another module uses the file, so Media must not delete it. */
const use = (database: string, name: string, type: string) =>
  query(
    database,
    `insert into media.file_back_refs (file_id,service,entity_type,entity_id,role)
     select id,'browser-test',$2,gen_random_uuid(),'image' from media.files
     where original_name=$1 returning file_id`,
    [name, type],
  );

async function remove(page: Page, name: string) {
  const id = await file(page, name).getAttribute("row-id");
  await page.getByTestId("entity-actions-" + id).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
}

zaytraTest(
  {
    ui: "UI-flbd",
    aspect: "happy-path",
    title: "the list shows the state, the provider and the uses of every file",
  },
  async ({ page, request, endpoints }) => {
    const database = endpoints.databases.business;
    const suffix = Date.now().toString(36);
    const names = ["failed", "pending", "running"].map((state) => `${state}-${suffix}.png`);
    await openFiles({ page, request, endpoints });
    await upload(page, ...names);
    for (const [index, status] of ["FAILED", "PENDING", "PROCESSING"].entries()) {
      await query(database, "update media.files set processing_status=$2 where original_name=$1", [
        names[index],
        status,
      ]);
    }
    await use(database, names[0], "user");
    await use(database, names[1], "user");
    await use(database, names[1], "organization");
    await page.reload();
    await expect(file(page, names[0])).toContainText("Failed");
    await expect(file(page, names[0])).toContainText("1 user");
    await expect(file(page, names[0])).toContainText("S3");
    await expect(file(page, names[1])).toContainText("Pending");
    await expect(file(page, names[2])).toContainText("Processing");
    await page.getByRole("button", { name: "2 references" }).click();
    await expect(page.getByText("1 organization", { exact: true })).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-flso",
    aspect: "happy-path",
    title: "sorting, searching and paging are kept in the address",
  },
  async ({ page, request, endpoints }) => {
    const seed = `seed-${Date.now().toString(36)}.png`;
    await openFiles({ page, request, endpoints });
    await upload(page, seed);
    const added = await query(
      endpoints.databases.business,
      `with added as (
         insert into media.files (id,asset_group_id,provider,origin,url,mime_type,ext,size_bytes,
           original_name,media_type,processing_status,created_at)
         select gen_random_uuid(),asset_group_id,provider,origin,url,mime_type,ext,1000+n,
           'copy-'||lpad(n::text,2,'0')||'.png',media_type,processing_status,
           created_at-n*interval '1 minute'
         from media.files, generate_series(1,24) n where original_name=$1 returning id)
       insert into media.file_deletion_states (file_id) select id from added returning file_id`,
      [seed],
    );
    expect(added).toHaveLength(24);
    await page.reload();
    const next = page.getByRole("button", { name: "Next", exact: true });
    const previous = page.getByRole("button", { name: "Previous", exact: true });
    // The newest file comes first.
    await expect(rows(page).first()).toContainText(seed);
    await expect(page.getByText(/1–20 of 25/)).toBeVisible();
    await expect(previous).toBeDisabled();
    await next.click();
    await expect(page.getByText(/21–25 of 25/)).toBeVisible();
    await expect(rows(page)).toHaveCount(5);
    await expect(next).toBeDisabled();
    await previous.click();
    await expect(page.getByText(/1–20 of 25/)).toBeVisible();

    await page.getByRole("columnheader", { name: "File" }).click();
    await expect(page).toHaveURL(/sort=/);
    await expect(rows(page).first()).toContainText("copy-01.png");
    await page.reload();
    await expect(rows(page).first()).toContainText("copy-01.png");

    await page.getByRole("combobox").filter({ hasText: "20" }).click();
    await page.getByRole("option", { name: "50" }).click();
    await expect(rows(page)).toHaveCount(25);

    await expect(page.getByRole("listbox")).toHaveCount(0);
    await page.getByTestId("search-input").fill("copy-07");
    await page.getByTestId("search-input").press("Enter");
    await expect(rows(page)).toHaveCount(1);
    await page.reload();
    await expect(rows(page)).toHaveCount(1);
    await expect(page.getByTestId("filter-raw-search-input")).toHaveValue('"copy-07"');
  },
);

zaytraTest(
  {
    ui: "UI-flfc",
    aspect: "happy-path",
    title: "two filters are joined by a connector that the user can change",
  },
  async ({ page, request, endpoints }) => {
    await openFiles({ page, request, endpoints });
    await upload(page, "one.png", "two.png");
    const enter = async (value: string) => {
      await page.keyboard.type(value);
      await page.keyboard.press("Enter");
    };
    await page.getByTestId("add-filter-button").click();
    await page.getByTestId("filter-option-mediaType").click();
    await enter("video");
    await expect(page.getByText("No matching files")).toBeVisible();
    // The next filters are found by their name.
    await page.getByTestId("search-input").fill("width");
    await page.getByTestId("filter-autocomplete-option-width").click();
    await enter("32");
    await expect(page.getByText("No matching files")).toBeVisible();
    await page.getByRole("button", { name: "Connector AND: toggle" }).click();
    await expect(rows(page)).toHaveCount(1);
    await page.reload();
    await expect(page.getByRole("button", { name: "Connector OR: toggle" })).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
    await page.getByTestId("filter-badge-remove-width").click();
    await page.getByTestId("filter-badge-remove-mediaType").click();
    await expect(rows(page)).toHaveCount(2);
  },
);

zaytraTest(
  {
    ui: "UI-flrm",
    aspect: "error",
    title: "a removal can be cancelled, and a file in use stays with the reason",
  },
  async ({ page, request, endpoints }) => {
    const suffix = Date.now().toString(36);
    const [used, free, other] = ["used", "free", "other"].map((name) => `${name}-${suffix}.png`);
    await openFiles({ page, request, endpoints });
    await upload(page, used, free, other);
    await use(endpoints.databases.business, used, "user");

    const dialog = page.getByRole("alertdialog");
    await remove(page, other);
    await expect(dialog.getByText("Remove item?")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(file(page, other)).toBeVisible();
    await remove(page, used);
    await dialog.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByText(/Active references: 1/)).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();

    const select = async (name: string) => {
      const id = await file(page, name).getAttribute("row-id");
      await page.locator(`.ag-row[row-id="${id}"]`).getByRole("checkbox").first().check();
    };
    await select(used);
    await select(free);
    await expect(page.getByText("2 items selected")).toBeVisible();
    await page.getByRole("button", { name: "Cancel selection" }).click();
    await expect(page.getByText("2 items selected")).toHaveCount(0);
    await select(used);
    await select(free);
    await page.getByTestId("selection-panel-action-delete").click();
    await expect(dialog.getByText("Remove 2 items?")).toBeVisible();
    await confirmAction(page, "Remove");
    await expect(page.getByText(/^1 file was not deleted\./)).toBeVisible();
    await expect(file(page, free)).toHaveCount(0);
    await expect(file(page, used)).toBeVisible();
    await expect(page.getByText("1 item selected")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-flpv",
    aspect: "happy-path",
    title: "the preview moves with the keyboard and zooms and rotates an image",
  },
  async ({ page, request, endpoints }) => {
    await openFiles({ page, request, endpoints });
    await upload(page, "left.png", "right.png");
    await page.locator('[row-index="0"]').getByText(/\.png/).first().click();
    const dialog = page.getByRole("dialog");
    const button = (name: string) => dialog.getByRole("button", { name, exact: true });
    await expect(dialog.getByText(/ · 1 \/ 2$/)).toBeVisible();
    await expect(button("Previous")).toBeDisabled();
    await page.keyboard.press("ArrowRight");
    await expect(dialog.getByText(/ · 2 \/ 2$/)).toBeVisible();
    await expect(button("Next")).toBeDisabled();
    await page.keyboard.press("ArrowLeft");
    await expect(dialog.getByText(/ · 1 \/ 2$/)).toBeVisible();

    const image = dialog.getByRole("img", { name: /\.png$/ });
    await button("Zoom out").click();
    await expect(button("Zoom out")).toBeDisabled();
    for (let step = 0; step < 5; step++) {
      await button("Zoom in").click();
    }
    await expect(button("Zoom in")).toBeDisabled();
    await button("Rotate right").click();
    await expect(image).toHaveAttribute("style", /scale\(3\) rotate\(90deg\)/);
    await button("Rotate left").click();
    await expect(image).toHaveAttribute("style", /rotate\(0deg\)/);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: "UI-fler",
    aspect: "recovery",
    title: "a file list that did not load can be loaded again",
  },
  async ({ page, request, endpoints }) => {
    const { projectPath } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const restore = await failOperation(page, "Files");
    await page.goto(adminOrigin + projectPath + "/files");
    await expect(page.getByTestId("error-state")).toContainText("Failed to load data");
    await restore();
    await page.getByTestId("error-state-retry").click();
    await expect(page.getByText("No files yet")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-flrl",
    aspect: "auth-forbidden",
    title: "a project manager works with files, but the apps stay closed",
  },
  async ({ page, request, endpoints }) => {
    const { owner, projectPath } = await openAsProjectMember(
      { page, request, endpoints },
      "manager",
      "/files",
    );
    await storageReady(
      endpoints.databases.business,
      decodeGlobalIdByType(owner.organizationId, GlobalIdEntity.Organization),
    );
    await upload(page, "managed.png");
    await page.goto(adminOrigin + projectPath + "/system/settings/apps");
    await expect(page.getByTestId("system-apps-error")).toContainText("Unable to load apps");
  },
);
