import type {
  APIRequestContext,
  Browser,
  BrowserContext,
  Locator,
  Page,
  Request,
  Response,
  Route,
} from "@playwright/test";
import { createHash, createHmac } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { testSmtp } from "../../services/iam/src/__tests__/support/smtp.js";
import { expect, test } from "./api.js";
import { query } from "./database.js";
import { memberSession, membership } from "./membership.js";
import { recipientAccount } from "./ownership.js";
import { standPort } from "./stand.js";
import { mediaStorage, storageReady } from "./storage.js";
import { recordGraphqlExecution } from "./testing.js";

/** Both hosts of the Admin server. The runner sets them only for `browser` spec files. */
export const adminOrigin = process.env.E2E_ADMIN_ORIGIN!;
export const opsOrigin = process.env.E2E_OPS_ORIGIN!;

type Endpoints = Parameters<typeof memberSession>[1];
type Mailbox = Awaited<ReturnType<typeof testSmtp>>;

export interface Credentials {
  readonly email: string;
  readonly password: string;
}

/** The address of the browser. IAM limits sign-ins by address, so every test has its own. */
export function clientAddress() {
  const [a, b] = createHash("sha256").update(test.info().testId).digest();
  return `198.18.${a}.${b}`;
}

/** Requests that a test answers itself. They never reach the platform and prove nothing. */
const answered = new WeakSet<Request>();
const observations = new Set<Promise<void>>();

/** Answer a request of the page in place of the platform. */
export async function answerRequest(route: Route, answer: Parameters<Route["fulfill"]>[0]) {
  answered.add(route.request());
  await route.fulfill(answer);
}

async function observeResponse(response: Response) {
  const request = response.request();
  const { origin, pathname } = new URL(response.url());
  if (request.method() !== "POST" || !pathname.endsWith("/graphql") || answered.has(request)) {
    return;
  }
  // A file upload is a multipart request without a JSON body.
  if (!request.headers()["content-type"]?.startsWith("application/json")) {
    return;
  }
  const { query: document, operationName, variables } = request.postDataJSON();
  // The owner recovery names its operation instead of sending a document.
  if (!document) {
    return;
  }
  recordGraphqlExecution({
    surface: origin === opsOrigin ? "ops" : "admin",
    document,
    operationName,
    variables,
    httpStatus: response.status(),
    // The body is gone when the page has already left.
    body: await response.json().catch(() => undefined),
  });
}

/** Record the GraphQL operations that the pages of a browser context call, as coverage evidence. */
export function observeGraphql(context: BrowserContext) {
  context.on("response", (response) => {
    const observation = observeResponse(response).finally(() => observations.delete(observation));
    observations.add(observation);
  });
  return context;
}

/** The installed browser in English, with time for the sign-in delay that IAM may ask for. */
export function useAdminBrowser() {
  test.use({
    channel: process.env.E2E_CHROME_CHANNEL,
    locale: "en-US",
    // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
    extraHTTPHeaders: async ({}, use) => use({ "x-test-client-ip": clientAddress() }),
  });
  test.setTimeout(120_000);
  test.beforeAll(async () => {
    await mediaStorage();
  });
  test.beforeEach(({ context }) => {
    observeGraphql(context);
  });
  test.afterEach(async ({ context }) => {
    // A page that still polls must not call a handler of a test that has ended.
    await Promise.all(context.pages().map((page) => page.unrouteAll({ behavior: "ignoreErrors" })));
    await Promise.all(observations);
  });
}

export const field = (page: Page, name: string) => page.locator(`[data-zaytra-field="${name}"]`);
export const primary = (page: Page) => page.locator('[data-zaytra-element="primaryButton"]');

/** Fill the email field once React owns it: hydration discards a value that was typed earlier. */
async function fillEmail(page: Page, email: string) {
  const input = field(page, "emailAddress");
  await expect
    .poll(() =>
      input.evaluate((node) => Object.keys(node).some((key) => key.startsWith("__reactProps"))),
    )
    .toBe(true);
  await input.fill(email);
}

/** The first sign-in step of `@zaytra/auth`: the email address, then the chosen method. */
export async function enterEmail(page: Page, email: string) {
  await fillEmail(page, email);
  await primary(page).click();
}

export async function signIn(page: Page, { email, password }: Credentials) {
  await enterEmail(page, email);
  await field(page, "password").fill(password);
  await submitPassword(page);
}

export async function signUp(page: Page, { email, password }: Credentials) {
  await fillEmail(page, email);
  await field(page, "password").fill(password);
  await primary(page).click();
}

/** Submit a password and wait for the delay that IAM may ask for. */
export async function submitPassword(page: Page) {
  const button = primary(page);
  const submit = async () => {
    const result = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/auth/step");
    await button.click();
    return result;
  };
  let response = await submit();
  // Several accounts share an ingress address and the real IAM sign-in limit.
  if (response.status() === 429) {
    const seconds = Number(response.headers()["retry-after"]);
    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThanOrEqual(60);
    await expect(page.getByText(/Too many attempts/)).toBeVisible();
    // The form stays disabled until the delay that IAM reported has passed.
    await expect(button).toBeEnabled({ timeout: (seconds + 3) * 1000 });
    response = await submit();
  }
  expect(response.status()).toBe(200);
}

/** IAM opens no Ops session for an account without a role and does not tell why. */
export async function refusedOpsSignIn(page: Page, { email, password }: Credentials) {
  await page.goto(opsOrigin + "/sign-in?returnUrl=%2Forganizations");
  await enterEmail(page, email);
  await field(page, "password").fill(password);
  await primary(page).click();
  await expect(page.getByText("Incorrect email, password or code. Try again.")).toBeVisible();
  await expect(page.getByTestId("ops-sidebar")).toHaveCount(0);
}

/** The name that a new account must enter before it reaches the requested page. */
export async function completeProfile(page: Page) {
  await page.getByTestId("complete-profile-first-name-input").fill("Test");
  await page.getByTestId("complete-profile-last-name-input").fill("Owner");
  await page.getByTestId("complete-profile-submit-button").click();
}

export async function finishProfile(page: Page) {
  await completeProfile(page);
  await expect(page.getByText("Current session", { exact: true })).toBeVisible({ timeout: 15000 });
}

/** Sign a new account in and open an Admin page. */
export async function openAdmin(page: Page, account: Credentials, path: string) {
  await page.goto(adminOrigin + "/sign-in?returnUrl=" + encodeURIComponent(path));
  await signIn(page, account);
  await completeProfile(page);
  await expect(page).toHaveURL(adminOrigin + path, { timeout: 15000 });
}

/** The verified owner of a new organization with one project, signed in on an Admin page. */
export async function openWorkspace(
  { page, request, endpoints }: { page: Page; request: APIRequestContext; endpoints: Endpoints },
  path: (names: { organization: string; project: string }) => string,
) {
  const owner = await memberSession(request, endpoints);
  // The session fixture gives the organization and the project the same handle.
  const { name } = owner.project;
  await openAdmin(page, owner.account, path({ organization: name, project: name }));
  return { ...owner, organization: name, projectPath: `/${name}/${name}` };
}

/** The owner of a new organization on the page with the files of its project. */
export async function openFiles(context: Parameters<typeof openWorkspace>[0]) {
  const workspace = await openWorkspace(
    context,
    ({ organization, project }) => `/${organization}/${project}/files`,
  );
  await storageReady(context.endpoints.databases.business, workspace.organization);
  return workspace;
}

/** A verified user with one role in the project of another owner, signed in on a project page. */
export async function openAsProjectMember(
  { page, request, endpoints }: { page: Page; request: APIRequestContext; endpoints: Endpoints },
  role: "viewer" | "manager" | "admin",
  path: string,
) {
  const group = await membership(request, endpoints);
  const member = await recipientAccount(request, endpoints);
  const { id, name } = group.owner.project;
  await group.invite(member.email, "org", "member");
  await query(
    endpoints.databases.business,
    `insert into iam.user_role (organization_id,user_id,domain,role_id)
     select r.organization_id,u.id,r.domain,r.id from iam.role r, iam.auth_user u
     where r.domain=$1 and r.name=$2 and u.email=$3`,
    [`project:${decodeGlobalIdByType(id, GlobalIdEntity.Project)}`, role, member.email],
  );
  await openAdmin(page, member, `/${name}/${name}${path}`);
  return { ...group, member, projectPath: `/${name}/${name}` };
}

/** Move the sign-ins of an account past the time in which IAM accepts a sensitive action. */
export async function ageSessions(database: string, email: string) {
  const aged = await query(
    database,
    `update iam.auth_session set created_at=now()-interval '11 minutes'
     where user_id in (select id from iam.auth_user where email=$1) returning id`,
    [email],
  );
  expect(aged.length).toBeGreaterThan(0);
}

/** Turn two-factor authentication on from the profile page. IAM then ends every session. */
export async function enableTwoFactor(page: Page, password: string) {
  await page.getByRole("button", { name: "Enable 2FA" }).click();
  await page.locator("#factor-password").fill(password);
  await page.getByRole("button", { name: "Enable 2FA" }).click();
  const key = await page.locator("form code").innerText();
  const backupCodes = (await page.locator("form pre").innerText()).split(/\s+/u).filter(Boolean);
  await page.locator("#confirm-factor").fill(totp(key));
  await page.getByRole("button", { name: "Confirm and enable 2FA" }).click();
  await expect(field(page, "emailAddress")).toBeVisible();
  return { key, backupCodes };
}

/** Set up the second factor that the installation requires, starting at the email step. */
export async function enrollFactor(page: Page, account: Credentials) {
  await signIn(page, account);
  const key = await page.locator("code").first().innerText();
  const digit = page.getByLabel("Verification code 1", { exact: true });
  // A complete code submits itself.
  await digit.fill(totp(key));
  await expect(page.getByText(/^Authenticator confirmed\./)).toBeVisible();
  await field(page, "password").fill(account.password);
  await field(page, "password").press("Enter");
  await digit.fill(totp(key));
}

/** Fail one GraphQL operation of the page until the returned function is called. */
export async function failOperation(page: Page, operation: string) {
  const url = "**/graphql";
  const handler = async (route: Route) => {
    if (route.request().postDataJSON()?.operationName === operation) {
      await answerRequest(route, { status: 503, json: {} });
    } else {
      await route.fallback();
    }
  };
  await page.route(url, handler);
  return () => page.unroute(url, handler);
}

/** Change the answer of one GraphQL operation, for a state that a healthy stack does not have. */
export async function changeAnswer<T>(page: Page, operation: string, change: (data: T) => void) {
  await page.route("**/graphql", async (route) => {
    if (route.request().postDataJSON()?.operationName !== operation) {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    const body = await response.json();
    change(body.data as T);
    await route.fulfill({ response, json: body });
  });
}

/** Answer an auth request of the page with an error until the returned function is called. */
export async function failAuth(page: Page, path: string, status = 503, code = "AUTH_UNAVAILABLE") {
  const url = "**/api/auth/" + path;
  await page.route(url, (route) => route.fulfill({ status, json: { code } }));
  return () => page.unroute(url);
}

export type OperatorRole = "Owner" | "Admin" | "Support" | "Auditor";

/**
 * Ops refuses every change until the installation has had its first Owner, and from then on one
 * permanent Owner must remain. An account that nobody signs in with takes that place.
 */
async function foundInstallation(database: string) {
  await query(
    database,
    `with founder as (
       insert into iam.auth_user (id,realm_id,email,email_verified)
       select 'founder',id,'founder@example.test',true from iam.auth_realm where kind='platform'
       returning id,realm_id)
     insert into iam.platform_user (id,realm_id) select id,realm_id from founder`,
  );
  await query(
    database,
    `insert into iam.operator_assignment (user_id,role,assigned_by,purpose)
     values ('founder','Owner','fixture','Initial instance Owner')`,
  );
}

/** Make an existing account an operator of the installation. */
export async function assignOperator(database: string, email: string, role: OperatorRole) {
  const [state] = await query(
    database,
    "select bootstrapped_at is not null as ready from iam.operator_state where singleton",
  );
  if (!state.ready && role !== "Owner") {
    await foundInstallation(database);
  }
  const assigned = await query(
    database,
    `insert into iam.operator_assignment (user_id,role,assigned_by,purpose,expires_at)
     select id,$2::text,'fixture','Browser test',case when $2::text='Owner' then null else now()+interval '1 day' end
       from iam.auth_user where email=$1 returning user_id`,
    [email, role],
  );
  expect(assigned).toHaveLength(1);
  if (!state.ready) {
    await query(
      database,
      "update iam.operator_state set bootstrapped_at=now(),bootstrap_actor='fixture' where singleton",
      [],
    );
  }
}

/** Give an existing account a role and sign it in on the Ops host. */
export async function openOps(
  page: Page,
  database: string,
  account: Credentials,
  role: OperatorRole,
  path = "/organizations",
) {
  await assignOperator(database, account.email, role);
  await page.goto(opsOrigin + "/sign-in?returnUrl=" + encodeURIComponent(path));
  await signIn(page, account);
  await expect(page).toHaveURL(opsOrigin + path, { timeout: 15000 });
  await expect(page.getByTestId("ops-sidebar")).toBeVisible();
}

/** Work in Ops as a new operator, in a browser context of its own. */
export async function asOperator(
  {
    browser,
    request,
    endpoints,
  }: { browser: Browser; request: APIRequestContext; endpoints: Endpoints },
  role: OperatorRole,
  use: (page: Page, account: Awaited<ReturnType<typeof recipientAccount>>) => Promise<void>,
) {
  const account = await recipientAccount(request, endpoints);
  const context = observeGraphql(await browser.newContext({ locale: "en-US" }));
  try {
    const page = await context.newPage();
    await openOps(page, endpoints.databases.business, account, role);
    await use(page, account);
  } finally {
    await context.close();
  }
}

/** Find an organization in Ops and open its page. */
export async function openOpsOrganization(page: Page, handle: string) {
  await page.goto(opsOrigin + "/organizations");
  await page.getByPlaceholder("Search handle, name or owner ID").fill(handle);
  await row(page, handle).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/organizations\/[^/]+$/);
}

/** Choose the 15th of the next month in a date field, which is always in the future. */
export async function chooseFutureDate(page: Page, label: string) {
  await page.locator("label", { hasText: label }).locator("..").getByRole("button").first().click();
  await chooseFutureDay(page);
}

/** Choose the same day in a calendar that is already open. */
export async function chooseFutureDay(page: Page) {
  await page.getByRole("button", { name: /next month/i }).click();
  await page.getByRole("button", { name: /\b15(th)?,/ }).click();
}

/** Mail that IAM sends during one test. */
export async function withMailbox(use: (mailbox: Mailbox) => Promise<void>) {
  const mailbox = await testSmtp(standPort(15125));
  try {
    await use(mailbox);
  } finally {
    await mailbox.close();
  }
}

export const otpPattern = /\b[0-9]{6}\b/u;
export const uuidPattern = /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/u;

/** Wait for a message with a match, for example a one-time code or an invitation code. */
export async function mailed(mailbox: Mailbox, recipient: string, pattern: RegExp) {
  const find = () =>
    mailbox.mail
      .filter((mail) => mail.recipient.includes(recipient))
      .flatMap((mail) => mail.text.match(pattern)?.[0] ?? [])
      .at(-1);
  await expect.poll(find, { timeout: 20000 }).toBeTruthy();
  return find()!;
}

export const row = (page: Page, text: string | RegExp) =>
  page.getByRole("row").filter({ hasText: text });

/** Open the menu of a table row and choose an action. */
export async function rowAction(page: Page, target: Locator, action: string) {
  // A menu that is still closing takes the focus back and closes the next one.
  await expect(page.getByRole("menu")).toHaveCount(0);
  await target.getByRole("button", { name: /actions/i }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

/** Accept the confirmation dialog, typing the requested text first. */
export async function confirmAction(page: Page, action: string, text?: string) {
  const dialog = page.getByRole("alertdialog");
  const button = dialog.getByRole("button", { name: action, exact: true });
  if (text !== undefined) {
    await expect(button).toBeDisabled();
    await dialog.getByRole("textbox").fill(text);
  }
  await button.click();
  await expect(dialog).toBeHidden();
}

/** A solid square PNG for the image fields and the project files. */
export function png(name: string, size = 64) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  // 8 bits per channel, RGB.
  header.set([8, 2, 0, 0, 0], 8);
  const pixels = Buffer.alloc(size * (1 + size * 3), 0x7f);
  for (let line = 0; line < size; line++) {
    pixels[line * (1 + size * 3)] = 0;
  }
  const buffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return { name, mimeType: "image/png", buffer };
}

/** The current RFC 6238 code of an authenticator key, as an authenticator app shows it. */
export function totp(key: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...key].map((char) => alphabet.indexOf(char).toString(2).padStart(5, "0")).join("");
  const secret = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", secret).update(counter).digest();
  const offset = hash.at(-1)! & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
