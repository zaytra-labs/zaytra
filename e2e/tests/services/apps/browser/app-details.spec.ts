import type { Page } from "@playwright/test";
import {
  adminOrigin,
  changeAnswer,
  failOperation,
  openAdmin,
  openWorkspace,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { installProvider } from "../../../../fixtures/delivery.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

type Names = { organization: string; project: string };
const apps = ({ organization, project }: Names) =>
  `/${organization}/${project}/system/settings/apps`;

const started = {
  "Install app": "Mailer installation started",
  Suspend: "Mailer suspend started",
  Resume: "Mailer resume started",
};

/** Make a lifecycle change of the Mailer in the open app window and wait for its result. */
async function change(page: Page, action: keyof typeof started, next: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: action, exact: true }).click();
  const confirm = page.getByRole("alertdialog");
  if (action !== "Resume") {
    await confirm.getByRole("button", { name: new RegExp("^" + action) }).click();
  }
  await expect(page.getByText(started[action])).toBeVisible();
  await expect(dialog.getByRole("button", { name: next, exact: true })).toBeVisible({
    timeout: 30000,
  });
}

zaytraTest(
  {
    ui: "UI-apst",
    aspect: "happy-path",
    title: "the app list and the app window report every state of an app",
  },
  async ({ page, request, endpoints }) => {
    const { projectPath } = await openWorkspace({ page, request, endpoints }, apps);
    // The open app window hides the list behind it from assistive technology.
    const app = page.getByRole("row", { includeHidden: true }).filter({ hasText: "Mailer" });
    await expect(app).toContainText("Available");
    await expect(row(page, "Twilio")).toContainText("Available");
    await app.click();
    const dialog = page.getByRole("dialog");
    const confirm = page.getByRole("alertdialog");
    await expect(
      dialog.getByText("This app does not request additional permissions."),
    ).toBeVisible();

    await dialog.getByRole("button", { name: "Install app" }).click();
    await expect(confirm.getByText("Install Mailer?")).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog.getByRole("button", { name: "Install app" })).toBeVisible();
    await change(page, "Install app", "Suspend");
    await expect(app).toContainText("Setup required", { timeout: 30000 });

    await dialog.getByRole("button", { name: "Suspend", exact: true }).click();
    await expect(
      confirm.getByText("The app and its integrations will stop working until the app is resumed."),
    ).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await change(page, "Suspend", "Resume");
    await expect(app).toContainText("Suspended");

    // A suspended app has no page and no entry in the sidebar.
    await page.goto(adminOrigin + projectPath + "/apps/zaytra-smtp");
    await expect(page.getByTestId("app-not-active")).toBeVisible();
    await expect(page.getByTestId("app-sidebar").getByRole("link", { name: "Mailer" })).toHaveCount(
      0,
    );

    await page.goto(adminOrigin + projectPath + "/system/settings/apps");
    await app.click();
    await change(page, "Resume", "Suspend");
    await dialog.getByRole("link", { name: "Open" }).click();
    await expect(page).toHaveURL(/\/apps\/zaytra-smtp\/connections$/);
    await expect(
      page.getByTestId("app-sidebar").getByRole("link", { name: "Mailer" }),
    ).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-apcm",
    aspect: "happy-path",
    title: "a user comments on the history of an app and opens all of it",
  },
  async ({ page, request, endpoints }) => {
    await openWorkspace({ page, request, endpoints }, apps);
    await row(page, "Mailer").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Install app" })).toBeVisible();
    await expect(dialog.getByLabel("Add a comment")).toHaveCount(0);
    await change(page, "Install app", "Suspend");

    const comment = dialog.getByLabel("Add a comment");
    const post = dialog.getByRole("button", { name: "Post comment" });
    const cards = dialog.getByTestId("audit-comment-card");
    await expect(comment).toBeVisible({ timeout: 30000 });
    await expect(post).toBeDisabled();
    await comment.fill("   ");
    await expect(post).toBeDisabled();
    const restore = await failOperation(page, "AuditCommentCreate");
    await comment.fill("Comment 1");
    await post.click();
    await expect(
      dialog.getByText("Could not confirm the change. Refresh the activity or retry."),
    ).toBeVisible();
    await expect(comment).toHaveValue("Comment 1");
    await restore();
    for (let number = 1; number <= 4; number++) {
      await comment.fill("Comment " + number);
      await post.click();
      await expect(comment).toHaveValue("");
      await expect(cards.filter({ hasText: "Comment " + number })).toBeVisible();
    }
    await dialog.getByTestId("audit-timeline-show-more").click();
    await expect(page.getByText("Activity log: Mailer")).toBeVisible();
    await expect(page.getByRole("dialog").last().getByTestId("audit-comment-card")).toHaveCount(4);
  },
);

zaytraTest(
  {
    ui: "UI-aper",
    aspect: "recovery",
    title: "apps that did not load are reported",
  },
  async ({ page, request, endpoints }) => {
    await openWorkspace({ page, request, endpoints }, apps);
    await expect(row(page, "Mailer")).toBeVisible();
    const restore = await failOperation(page, "AppsManagement");
    await page.reload();
    await expect(page.getByTestId("system-apps-error")).toContainText("Unable to load apps");
    await restore();
    await page.reload();
    await expect(row(page, "Mailer")).toBeVisible();
  },
);

zaytraTest(
  {
    sc: "SC-axr9",
    ui: "UI-aplc",
    aspect: "happy-path",
    title: "the page of an app appears on its own when the installation ends",
  },
  async ({ page, request, endpoints }) => {
    const { owner } = await installProvider(request, endpoints, "zaytra-smtp");
    const { name } = owner.project;
    await openAdmin(page, owner.account, `/${name}/${name}/system/settings/apps`);
    let installing = true;
    await changeAnswer<{ adminExtensions: unknown[] }>(page, "AdminExtensions", (data) => {
      if (installing) {
        data.adminExtensions = [];
      }
    });
    await changeAnswer<{
      apps: { edges: { node: { installation: { status: string } | null } }[] };
    }>(page, "AppsManagement", ({ apps }) => {
      for (const { node } of apps.edges) {
        if (installing && node.installation) {
          node.installation.status = "INSTALLING";
        }
      }
    });

    const answered = page.waitForResponse(
      (response) =>
        response.url().endsWith("/graphql") &&
        response.request().postDataJSON()?.operationName === "AppsManagement",
    );
    await page.goto(`${adminOrigin}/${name}/${name}/apps/zaytra-smtp`);
    await answered;
    const inactive = page.getByTestId("app-not-active");
    await expect(inactive).toHaveCount(0);
    installing = false;
    await expect(page.getByText("No SMTP connections configured")).toBeVisible({ timeout: 15000 });
    await expect(inactive).toHaveCount(0);
  },
);
