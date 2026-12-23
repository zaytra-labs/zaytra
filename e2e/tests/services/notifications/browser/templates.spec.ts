import {
  adminOrigin,
  failOperation,
  openAdmin,
  openAsProjectMember,
  openWorkspace,
  row,
  useAdminBrowser,
} from "../../../../fixtures/admin-browser.js";
import { installProvider } from "../../../../fixtures/delivery.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

useAdminBrowser();

type Names = { organization: string; project: string };
const notifications = ({ organization, project }: Names) =>
  `/${organization}/${project}/system/notifications`;

zaytraTest(
  {
    ui: "UI-ntls",
    aspect: "happy-path",
    title: "both audiences list their notifications and the apps that deliver them",
  },
  async ({ page, request, endpoints }) => {
    const { owner } = await installProvider(request, endpoints, "zaytra-smtp");
    const { name } = owner.project;
    const path = notifications({ organization: name, project: name });
    await openAdmin(page, owner.account, path);
    for (const definition of ["Email verification", "Sign-in code", "Password reset"]) {
      await expect(row(page, definition)).toContainText("Required");
    }
    await row(page, "Mailer").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Suspend", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    const audience = (label: string) => page.getByRole("link", { name: label });
    await audience("Staff notifications").click();
    await expect(page).toHaveURL(adminOrigin + path + "/staff");
    await expect(audience("Staff notifications")).toHaveAttribute("aria-current", "page");
    await expect(page.getByText("No notifications")).toBeVisible();
    await audience("User notifications").click();
    await expect(row(page, "Sign-in code")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-ntsm",
    aspect: "error",
    title: "the SMS text and another language are edited on their own",
  },
  async ({ page, request, endpoints }) => {
    await openWorkspace({ page, request, endpoints }, notifications);
    const definition = row(page, "Sign-in code");
    const dialog = page.getByRole("dialog");
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    const message = dialog.getByRole("textbox", { name: "SMS message" });
    const language = dialog.getByRole("combobox", { name: "Template language" });
    await definition.click();
    await expect(save).toBeDisabled();
    await dialog.getByRole("radio", { name: "SMS" }).click();
    await expect(dialog.getByText(/^Messages longer than 160 GSM-7 characters/)).toBeVisible();
    await message.fill("");
    await expect(language).toBeDisabled();
    await save.click();
    await expect(dialog.getByText("Message is required.")).toBeVisible();
    await message.fill("Your code");
    await save.click();
    await expect(page.getByText("Notification template updated")).toBeVisible();

    await definition.click();
    await language.click();
    await page
      .getByRole("option", { name: /German/ })
      .first()
      .click();
    const subject = dialog.getByRole("textbox", { name: "Email subject" });
    // A new translation starts from the English text.
    await expect(subject).not.toHaveText("");
    const english = await subject.innerText();
    await subject.fill("Translated subject");
    await save.click();
    await expect(dialog).toHaveCount(0);
    await definition.click();
    await expect(subject).toHaveText(english);
    await language.click();
    await page
      .getByRole("option", { name: /German/ })
      .first()
      .click();
    await expect(subject).toHaveText("Translated subject");
    await language.click();
    await page
      .getByRole("option", { name: /English/ })
      .first()
      .click();
    await dialog.getByRole("radio", { name: "SMS" }).click();
    await expect(message).toHaveText("Your code");
  },
);

zaytraTest(
  {
    ui: "UI-nter",
    aspect: "error",
    title: "an invalid template keeps the window open, and unsaved text is not lost silently",
  },
  async ({ page, request, endpoints }) => {
    await openWorkspace({ page, request, endpoints }, notifications);
    const definition = row(page, "Password reset");
    const dialog = page.getByRole("dialog");
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    const mode = (name: string) => dialog.getByRole("radio", { name, exact: true });
    const body = dialog.getByRole("textbox", { name: "Email template body" });
    await definition.click();
    await mode("Variables").click();
    await expect(dialog.getByText(/^\{\{ .+ \}\}$/).first()).toBeVisible();
    await expect(dialog.getByText("required", { exact: true }).first()).toBeVisible();
    await mode("Edit").click();
    await body.fill("");
    await save.click();
    await expect(dialog.getByText("Template body is required.")).toBeVisible();
    await body.fill("{{#if}}");
    await mode("Preview").click();
    await expect(dialog.getByText("Preview is unavailable")).toBeVisible();
    await expect(dialog.getByTestId("form-error-global")).toBeVisible();

    await mode("Edit").click();
    await body.fill("<p>Unsaved text</p>");
    await mode("Preview").click();
    await expect(dialog.frameLocator("iframe").getByText("Unsaved text")).toBeVisible();
    const restore = await failOperation(page, "NotificationTemplateUpdate");
    await save.click();
    await expect(dialog.getByTestId("form-error-global")).toBeVisible();
    await restore();
    await page.keyboard.press("Escape");
    const leave = page.getByRole("alertdialog");
    await leave.getByRole("button", { name: "Stay" }).click();
    await expect(save).toBeEnabled();
    await page.keyboard.press("Escape");
    await leave.getByRole("button", { name: "Leave" }).click();
    await expect(dialog).toHaveCount(0);
  },
);

zaytraTest(
  {
    ui: "UI-ntld",
    aspect: "recovery",
    title: "notification settings that did not load can be loaded again",
  },
  async ({ page, request, endpoints }) => {
    const { projectPath } = await openWorkspace({ page, request, endpoints }, () => "/workspace");
    const restore = await failOperation(page, "NotificationSettings");
    await page.goto(adminOrigin + projectPath + "/system/notifications");
    const error = page.getByTestId("notification-page-error");
    await expect(error).toContainText("Unable to load notification settings");
    await restore();
    await error.getByRole("button", { name: "Retry" }).click();
    await expect(row(page, "Sign-in code")).toBeVisible();
  },
);

zaytraTest(
  {
    ui: "UI-ntro",
    aspect: "auth-forbidden",
    title: "a project manager reads the notifications but cannot change a template",
  },
  async ({ page, request, endpoints }) => {
    await openAsProjectMember({ page, request, endpoints }, "manager", "/system/notifications");
    await row(page, "Sign-in code").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Email subject" }).fill("Refused subject");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog.getByTestId("form-error-global")).toBeVisible();
    await expect(page.getByText("Notification template updated")).toHaveCount(0);
  },
);
