import type { APIRequestContext, Page } from "@playwright/test";
import {
  adminOrigin,
  failOperation,
  openAdmin,
  row,
  rowAction,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { installProvider } from "../../../../fixtures/delivery.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

type Endpoints = Parameters<typeof installProvider>[1];

/** The owner of a project with the installed Mailer, signed in on its connection list. */
async function openMailer(page: Page, request: APIRequestContext, endpoints: Endpoints) {
  const { owner } = await installProvider(request, endpoints, "zaytra-smtp");
  const { name } = owner.project;
  const path = `/${name}/${name}/apps/zaytra-smtp/connections`;
  await openAdmin(page, owner.account, path);
  return adminOrigin + path;
}

/** Choose an option of a select field in the connection form. */
async function choose(page: Page, field: "provider" | "security", option: string) {
  await page.locator("#smtp-" + field).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function add(page: Page, name: string) {
  await page.getByTestId("data-layout-create-button").click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#smtp-display-name").fill(name);
  await choose(page, "provider", "Custom SMTP");
  await dialog.locator("#smtp-host").fill("smtp.example.test");
  await dialog.getByRole("button", { name: "Add connection" }).click();
  await expect(page).toHaveURL(/\/connections\/[^/]+$/);
  return page.url();
}

zaytraTest(
  {
    ui: "UI-smpr",
    aspect: "happy-path",
    title: "a preset fills the server, and every required value unlocks the new connection",
  },
  async ({ page, request, endpoints }) => {
    await openMailer(page, request, endpoints);
    await expect(page.getByText("No SMTP connections configured")).toBeVisible();
    await page.getByTestId("data-layout-create-button").click();
    const dialog = page.getByRole("dialog");
    const field = (name: string) => dialog.locator("#smtp-" + name);
    const submit = dialog.getByRole("button", { name: "Add connection" });
    for (const [provider, host, username] of [
      ["Mailchimp Transactional", "smtp.mandrillapp.com", ""],
      ["Google Workspace", "smtp.gmail.com", ""],
      ["SendGrid", "smtp.sendgrid.net", "apikey"],
    ]) {
      await choose(page, "provider", provider);
      await expect(field("host")).toHaveValue(host);
      await expect(field("username")).toHaveValue(username);
      await expect(field("port")).toHaveValue("587");
    }
    await expect(dialog.getByText("API key", { exact: true })).toBeVisible();
    await field("display-name").fill("Relay");
    await expect(submit).toBeDisabled();
    await field("password").fill("test-credential");
    await expect(submit).toBeEnabled();
    await field("username").fill("");
    await expect(submit).toBeDisabled();

    // A custom relay may work without a sign-in.
    await choose(page, "provider", "Custom SMTP");
    await expect(submit).toBeDisabled();
    await field("password").fill("");
    await field("host").fill("relay.example.test");
    await field("port").fill("25");
    await choose(page, "security", "None");
    const restore = await failOperation(page, "SmtpConnectionCreate");
    await submit.click();
    await expect(page.getByText("Unable to add SMTP connection")).toBeVisible();
    await restore();
    await submit.click();
    await expect(page.getByText("SMTP connection added")).toBeVisible();
    await expect(page.locator("#smtp-port")).toHaveValue("25");
    await expect(page.locator("#smtp-security")).toContainText("None");
  },
);

zaytraTest(
  {
    ui: "UI-smdt",
    aspect: "error",
    title: "the connection page activates, keeps the credential and reports a lost connection",
  },
  async ({ page, request, endpoints }) => {
    const list = await openMailer(page, request, endpoints);
    const urls = [];
    for (const name of ["First", "Second"]) {
      await page.goto(list);
      urls.push(await add(page, name));
    }
    const statuses = {
      active: "This connection delivers the project's outgoing email.",
      inactive: "This connection is configured but is not currently used for delivery.",
    };
    const activate = page.getByRole("button", { name: "Make active" });
    // One of the two connections is not used yet.
    await page.goto(urls[0]);
    await expect(
      page.getByText(statuses.active).or(page.getByText(statuses.inactive)),
    ).toBeVisible();
    if (!(await activate.isVisible())) {
      urls.reverse();
      await page.goto(urls[0]);
    }
    await activate.click();
    await expect(page.getByText(statuses.active)).toBeVisible();

    const save = page.getByRole("button", { name: "Save changes" });
    await expect(save).toBeDisabled();
    await page.locator("#smtp-username").fill("mailer");
    await expect(save).toBeDisabled();
    await page.locator("#smtp-password").fill("test-credential");
    await save.click();
    await expect(page.getByText("SMTP connection updated")).toBeVisible();
    await expect(page.getByText(/^Leave blank to keep the stored credential\./)).toBeVisible();
    await page.locator("#smtp-host").fill("");
    await expect(save).toBeDisabled();
    await page.locator("#smtp-host").fill("kept.example.test");
    await expect(save).toBeEnabled();
    const restore = await failOperation(page, "SmtpConnectionUpdate");
    await save.click();
    await expect(page.getByText("Unable to update SMTP connection")).toBeVisible();
    await restore();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page).toHaveURL(list);

    await page.goto(list + "/unknown");
    await expect(page.getByText("SMTP connection not found")).toBeVisible();
    const failed = await failOperation(page, "SmtpConnections");
    await page.goto(list);
    await expect(page.getByTestId("smtp-load-error")).toBeVisible();
    await failed();
  },
);

zaytraTest(
  {
    ui: "UI-smgn",
    aspect: "auth-forbidden",
    title: "a disconnected connection is named in the warning and cannot be used again",
  },
  async ({ page, request, endpoints }) => {
    const list = await openMailer(page, request, endpoints);
    const url = await add(page, "Old relay");
    await page.goto(list);
    const connection = row(page, "Old relay");
    await rowAction(page, connection, "Disconnect");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("This action is permanent and cannot be undone")).toBeVisible();
    await expect(dialog.getByText("Erase the stored password or API key")).toBeVisible();
    const confirmation = dialog.locator("#smtp-disconnect-confirmation");
    await confirmation.fill("Other relay");
    await expect(confirmation).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.getByRole("button", { name: "Disconnect connection" })).toBeDisabled();
    await confirmation.fill("Old relay");
    await confirmation.press("Enter");
    await expect(page.getByText("SMTP connection disconnected")).toBeVisible();

    await expect(connection).toContainText("Disconnected");
    await expect(connection.getByRole("button")).toHaveCount(0);
    await connection.click();
    await expect(page).toHaveURL(list);
    await page.goto(url);
    await expect(
      page.getByText("This connection is permanently disabled and its credential was erased."),
    ).toBeVisible();
    await expect(page.locator("#smtp-host")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  },
);
