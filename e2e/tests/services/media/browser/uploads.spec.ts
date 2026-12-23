import type { Page } from "@playwright/test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { openFiles, png, row, useAdminBrowser } from "../../../../fixtures/admin-browser.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

const rows = (page: Page) => page.locator(".ag-center-cols-container [role=row]");

async function openUrls(page: Page) {
  await page.getByRole("button", { name: "Upload", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("upload-media-url-tab").click();
  const add = async (...urls: string[]) => {
    await dialog.getByLabel(/one per line/).fill(urls.join("\n"));
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
  };
  return { dialog, add };
}

zaytraTest(
  {
    ui: "UI-upfl",
    aspect: "error",
    title: "files that are too large, too many or empty are explained, and the others are uploaded",
  },
  async ({ page, request, endpoints }) => {
    await openFiles({ page, request, endpoints });
    await expect(page.getByText("Do you want to add one?")).toBeVisible();
    await page.getByRole("button", { name: "Upload", exact: true }).last().click();
    const dialog = page.getByRole("dialog");
    const input = dialog.getByTestId("upload-media-file-dragger").locator('input[type="file"]');
    const large = {
      name: "large.png",
      mimeType: "image/png",
      buffer: Buffer.alloc(11 * 1024 * 1024),
    };
    await input.setInputFiles([large]);
    await expect(page.getByText("large.png exceeds 10MB limit")).toBeVisible();
    await expect(dialog).toBeVisible();
    await input.setInputFiles([
      { name: "empty.png", mimeType: "image/png", buffer: Buffer.alloc(0) },
    ]);
    await expect(page.getByText("File is empty")).toBeVisible();

    const many = Array.from({ length: 21 }, (_, index) => png(`file-${index}.png`, 16 + index));
    await input.setInputFiles(many);
    await expect(page.getByText("Only the first 20 files will be uploaded")).toBeVisible();
    await expect(page.getByText("Uploaded 20 file(s)")).toBeVisible({ timeout: 60000 });
    await expect(dialog).toBeHidden();
    await expect(page.getByText("file-20.png")).toHaveCount(0);
    await expect(page.getByText(/1–20 of 20/)).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-upvl",
    aspect: "error",
    title: "the list of links refuses unsupported addresses and asks before it is lost",
  },
  async ({ page, request, endpoints }) => {
    await openFiles({ page, request, endpoints });
    const { dialog, add } = await openUrls(page);
    await expect(dialog.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
    const links = dialog.getByTestId("url-upload-section").getByRole("row");
    const invalid = page.getByText("Invalid URL. Please enter a valid image or YouTube URL.");
    for (const url of [
      "https://example.test/video.mp4",
      "https://user:secret@example.test/a.png",
      "https://example.test/a.png#part",
    ]) {
      await add(url);
      await expect(invalid.first()).toBeVisible();
      await expect(links).toHaveCount(0);
    }
    await add(...Array.from({ length: 21 }, (_, index) => `https://example.test/${index}.png`));
    await expect(page.getByText("Maximum 20 files allowed")).toBeVisible();

    // One line of the table is the header.
    await add("https://example.test/a.png", "https://example.test/a.png");
    await expect(links).toHaveCount(2);
    await add("https://example.test/b.png");
    await expect(links).toHaveCount(3);
    await row(page, "https://example.test/b.png").getByRole("button", { name: "Remove" }).click();
    await expect(links).toHaveCount(2);

    await page.keyboard.press("Escape");
    const leave = page.getByRole("alertdialog");
    await leave.getByRole("button", { name: "Stay" }).click();
    await expect(links).toHaveCount(2);
    await page.keyboard.press("Escape");
    await leave.getByRole("button", { name: "Leave" }).click();
    await expect(page.getByText("No files yet")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-upur",
    aspect: "recovery",
    title: "images are fetched by link, and failed links can be repeated",
  },
  async ({ page, request, endpoints }) => {
    let available = false;
    const server = createServer((incoming, response) => {
      if (incoming.url === "/late.png" && !available) {
        response.writeHead(404).end();
        return;
      }
      const size = incoming.url === "/late.png" ? 40 : 48;
      response.writeHead(200, { "content-type": "image/png" }).end(png("a.png", size).buffer);
    });
    server.listen(0);
    await once(server, "listening");
    // Media accepts a private address only as `localhost`, and only in development.
    const origin = "http://localhost:" + (server.address() as AddressInfo).port;
    try {
      await openFiles({ page, request, endpoints });
      const { dialog, add } = await openUrls(page);
      await add(origin + "/ready.png", origin + "/late.png");
      await expect(row(page, "/ready.png")).toContainText("Queued");
      await dialog.getByTestId("url-upload-start").click();
      await expect(row(page, "/ready.png")).toContainText("Ready", { timeout: 60000 });
      await expect(row(page, "/late.png")).toContainText("Failed", { timeout: 60000 });
      await expect(dialog.getByTestId("url-upload-status")).toHaveText("Processed 2 of 2");
      await expect(dialog.getByRole("button", { name: "Add ready files (1)" })).toBeVisible();

      available = true;
      await dialog.getByTestId("url-upload-retry").click();
      await expect(row(page, "/late.png")).toContainText("Ready", { timeout: 60000 });
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(rows(page)).toHaveCount(2);
    } finally {
      server.close();
      server.closeAllConnections();
    }
  },
);

zaytraTest(
  {
    ui: "UI-upyt",
    aspect: "happy-path",
    title: "a YouTube link becomes an external file with a player instead of the image tools",
  },
  async ({ page, request, endpoints }) => {
    // The test does not depend on the network: only the page would load the thumbnail and player.
    await page.route(/youtube\.com|youtube-nocookie\.com|ytimg\.com/, (route) => route.abort());
    await openFiles({ page, request, endpoints });
    const { dialog, add } = await openUrls(page);
    await add("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    await dialog.getByTestId("url-upload-start").click();
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(rows(page)).toContainText("YouTube");
    await rows(page).first().getByText("YouTube Video").click();
    await expect(dialog.getByRole("button", { name: "Close preview" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Zoom in" })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Next" })).toHaveCount(0);
  },
);
