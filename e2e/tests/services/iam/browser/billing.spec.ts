import { parseGlobalId } from "@zaytra/graphql-global-id";
import { randomUUID } from "node:crypto";
import {
  OrganizationCreateDocument,
  OrganizationMemberOperationAction,
  UpdateMembersDocument,
} from "../../../../codegen/graphql.js";
import { adminOrigin, openAdmin, useAdminBrowser } from "../../../../fixtures/admin-browser.js";
import { test } from "../../../../fixtures/api.js";
import { query } from "../../../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../../../fixtures/graphql.js";
import { platformOAuth } from "../../../../fixtures/platform-oauth.js";
import { expect, zaytraTest } from "../../../../fixtures/testing.js";

const origin = process.env.M4_MOCK_ORIGINS?.split(",")[0];
test.skip(!origin, "Optional billing overlay required");
useAdminBrowser();

zaytraTest(
  {
    sc: ["SC-x4ws", "SC-q4py"],
    aspect: "happy-path",
    title: "workspace billing without a project and payment across two debts",
  },
  async ({ page, request, endpoints }) => {
    test.setTimeout(360_000);
    expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(process.env.M4_MOCK_SECRET?.length).toBeGreaterThanOrEqual(32);
    const db = endpoints.databases.business;
    const register = async () => {
      const account = await platformOAuth(request, endpoints.iam);
      const { tokens } = await account.register();
      const [user] = await query(
        db,
        "update iam.auth_user set email_verified=true where email=$1 returning id",
        [account.email],
      );
      return { ...account, id: user.id, auth: { authorization: "Bearer " + tokens.access_token } };
    };
    const owner = await register();
    const operator = await register();
    await query(
      db,
      "insert into iam.operator_assignment (user_id,role,assigned_by,purpose,expires_at) values ($1,'Admin','fixture','Billing test',now()+interval '1 day')",
      [operator.id],
    );
    const handle = "billing-" + randomUUID();
    const { organizationCreate } = await graphql(
      request,
      endpoints.gateway,
      OrganizationCreateDocument,
      { input: { name: handle, displayName: "Billing demo" } },
      owner.auth,
    );
    expect(organizationCreate.userErrors).toEqual([]);
    const id = organizationCreate.organization!.id;
    const org = parseGlobalId(id).id;
    const selection = { ...owner.auth, "x-organization-id": id };
    const result = await graphql(
      request,
      endpoints.gateway,
      UpdateMembersDocument,
      {
        id,
        operations: {
          members: [
            {
              action: OrganizationMemberOperationAction.Invite,
              invite: {
                email: operator.email,
                roles: [{ domain: "org", role: "admin" }],
              },
            },
          ],
        },
      },
      selection,
    );
    expect(result.organizationUpdate.userErrors).toEqual([]);
    expect(result.organizationUpdate.operationResults.every((o) => o.applied)).toBe(true);
    await expect
      .poll(
        async () =>
          query(
            db,
            `select a.owner_id from billing.account a
    join billing.mock_customer c on a.customer_id=c.id where a.org=$1 and a.summary is not null`,
            [org],
          ),
        { timeout: 330000 },
      )
      .toEqual([{ owner_id: owner.id }]);
    expect(await query(db, "select id from iam.project where organization_id=$1", [org])).toEqual(
      [],
    );

    await openAdmin(page, owner, "/workspace/" + handle);
    await page.getByRole("tab", { name: "Plan & Billing" }).click({ timeout: 30000 });
    await expect(page.getByRole("button", { name: "Manage billing" })).toBeVisible();
    await page.getByRole("tab", { name: "Invoices", exact: true }).click();
    await expect(page.getByText("No invoices yet", { exact: true })).toBeVisible();
    const checkout = (
      await graphqlResponse(
        request,
        endpoints.gateway,
        "mutation OtherMember($key:String!){billingCheckout(commandKey:$key)}",
        { key: randomUUID() },
        { ...operator.auth, "x-organization-id": id },
      )
    ).response;
    expect((await checkout.json()).errors?.length).toBeGreaterThan(0);

    const send = async (amountMinor: number) => {
      const event = {
        id: randomUUID(),
        organizationId: org,
        price: "pro-monthly",
        chargeId: randomUUID(),
        subscriptionId: randomUUID(),
        status: "due",
        amountMinor,
        chargedAt: new Date().toISOString(),
        through: new Date(Date.now() + 86400000).toISOString(),
      };
      for (let i = 0; i < 2; i++) {
        const sent = await request.post(origin + "/mock/webhooks", {
          headers: { authorization: "Bearer " + process.env.M4_MOCK_SECRET },
          data: event,
        });
        expect(sent.status()).toBe(202);
      }
      return event.chargeId;
    };
    const first = await send(2900);
    const held = async () =>
      (
        await query(
          db,
          `select holds#>>'{BILLING,active}' active from iam.organization where id=$1`,
          [org],
        )
      )[0].active;
    await expect.poll(held, { timeout: 60000 }).toBe("true");
    for (const operation of ["balance", "payment"]) {
      const denied = await request.post(endpoints.gateway + "/graphql", {
        headers: { ...operator.auth, "x-zaytra-owner-recovery": "1" },
        data: {
          operation,
          organizationId: id,
          ...(operation === "payment" ? { commandKey: randomUUID() } : {}),
        },
      });
      expect(denied.status()).toBe(403);
    }
    const open = async (amount: string) => {
      await page.goto(adminOrigin + "/workspace");
      await page.getByRole("button", { name: "View amount due" }).click();
      await expect(page.getByText("Amount due " + amount, { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Manage billing" })).toHaveCount(0);
      await page.getByRole("button", { name: "Pay outstanding balance" }).click();
      await expect(page.getByRole("heading", { name: "Demo provider" })).toBeVisible();
      expect(new URL(page.url()).origin).toBe(origin);
    };
    const pay = async () => {
      const sessionId = new URL(page.url()).pathname.split("/").at(-1)!;
      await page.getByRole("button", { name: /^Pay the outstanding invoices/ }).click();
      await expect(page.getByText(/Recorded\. Return to Zaytra/)).toBeVisible();
      await expect
        .poll(
          async () =>
            (
              await query(
                db,
                `select 1 from billing.notice where org=$1 and source='mock'
       and event_id=$2 and processed_at is not null`,
                [org, "session/" + sessionId],
              )
            ).length,
          { timeout: 60000 },
        )
        .toBe(1);
    };
    await open("$29.00");
    const second = await send(1300);
    await pay();
    const invoice = async (charge: string) =>
      (
        await query(
          db,
          `select c.status from billing.mock_charge c
      join billing.mock_customer m on m.id=c.customer_id
      where c.id=$1 and m.org=$2`,
          [charge, org],
        )
      )[0].status;
    await expect.poll(() => invoice(first)).toBe("paid");
    expect(await invoice(second)).toBe("due");
    expect(await held()).toBe("true");
    await open("$13.00");
    await pay();
    await expect.poll(held, { timeout: 60000 }).toBe("false");
    expect(await invoice(second)).toBe("paid");
    expect(await query(db, "select id from iam.project where organization_id=$1", [org])).toEqual(
      [],
    );
  },
);
