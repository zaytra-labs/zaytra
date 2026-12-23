import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { testSmtp } from "../../../services/iam/src/__tests__/support/smtp.js";
import { test } from "../../fixtures/api.js";
import { query, workflowHistory } from "../../fixtures/database.js";
import { platformOAuth } from "../../fixtures/platform-oauth.js";
import { standPort } from "../../fixtures/stand.js";
import { expect, httpRequest, zaytraTest } from "../../fixtures/testing.js";

zaytraTest(
  {
    sc: "SC-zx41",
    surfaces: [
      "POST /auth/platform/headless/v1/transactions/{transaction}/email-otp/send",
      "POST /auth/platform/headless/v1/transactions/{transaction}/email-otp/verify",
      "POST /auth/platform/headless/v1/transactions/{transaction}/password/forgot",
    ],
    aspect: "recovery",
    title:
      "Platform delivery recovers after an SMTP rejection without persisting plaintext in DBOS",
  },
  async ({ request, endpoints }) => {
    test.setTimeout(60_000);
    const smtp = await testSmtp(standPort(15125));
    try {
      const auth = await platformOAuth(request, endpoints.iam);
      const { tokens } = await auth.register();
      const start = async () => {
        const tx = auth.transaction();
        const response = await httpRequest(
          request,
          auth.api + "/transactions",
          "/auth/platform/headless/v1/transactions",
          { method: "POST", headers: auth.headers, data: tx.fields },
        );
        expect(response.status()).toBe(201);
        return { ...tx, id: (await response.json()).transaction_id as string };
      };
      const step = async (id: string, name: string, data: Record<string, string>) => {
        const response = await httpRequest(
          request,
          auth.api + "/transactions/" + id + "/" + name,
          `/auth/platform/headless/v1/transactions/{transaction}/${name}`,
          { method: "POST", headers: auth.headers, data },
        );
        expect(response.status()).toBe(200);
        return response.json();
      };
      const first = await start();
      smtp.failOnce();
      const send = await step(first.id, "email-otp/send", { email: auth.email });
      expect(send.status).toBe("otp_sent");
      await expect.poll(() => smtp.mail.length, { timeout: 25000 }).toBe(2);
      const otp = smtp.mail[0].text.match(/\b[0-9]{6}\b/u)?.[0];
      if (!otp) {
        throw new Error("Missing sign-in code");
      }
      expect(smtp.mail[0].id).toMatch(/^<[^<>\s]+@example\.test>$/u);
      expect(smtp.mail[1].text === smtp.mail[0].text && smtp.mail[1].id === smtp.mail[0].id).toBe(
        true,
      );
      const signed = await step(send.transaction_id, "email-otp/verify", {
        email: auth.email,
        otp,
      });
      expect(signed.status).toBe("completed");
      await auth.exchange(signed.code, first.verifier, first.fields.nonce);
      const next = await start();
      const forgot = await step(next.id, "password/forgot", {
        email: auth.email,
        reset_uri: new URL("/reset", auth.redirectUri).href,
      });
      expect(forgot.status).toBe("reset_link_sent");
      await expect.poll(() => smtp.mail.length, { timeout: 15000 }).toBe(3);
      const { token: reset } = auth.recoveryLink(smtp.mail[2].text);
      await expect
        .poll(
          async () =>
            (
              await query(
                endpoints.databases.zaytra_dbos,
                "SELECT count(*)::int AS n FROM dbos.workflow_status WHERE attributes->>'zaytraOperation'='iam.authDelivery' AND status='SUCCESS'",
              )
            )[0].n,
          { timeout: 15000 },
        )
        .toBeGreaterThanOrEqual(3);
      const history = await query(
        endpoints.databases.zaytra_dbos,
        `
      SELECT w.inputs,w.output,w.error,w.deduplication_id,o.output AS step_output,o.error AS step_error
      FROM ${workflowHistory} w LEFT JOIN dbos.operation_outputs o USING (workflow_uuid)
      WHERE w.attributes->>'zaytraOperation'='iam.authDelivery'`,
      );
      const directory = dirname(process.env.E2E_ENDPOINTS!);
      const logs = readdirSync(directory)
        .filter((name) => name.endsWith(".log"))
        .map((name) => readFileSync(join(directory, name), "utf8"));
      const records = JSON.stringify([history, logs]);
      expect(
        records.includes(reset) ||
          records.includes(tokens.access_token) ||
          records.includes(auth.password),
      ).toBe(false);
      // Match message bodies, form fields and scalar step results, without treating a PID as an OTP.
      const otpField = new RegExp(
        String.raw`(?:\b(?:otp|code|secret|password)\b["']?\s*[:=]\s*["']?|one-time code to sign in\s+)${otp}(?!\d)`,
        "iu",
      );
      expect(
        [JSON.stringify(history), ...logs].some((line) =>
          otpField.test(line.replaceAll("\\n", "\n")),
        ),
      ).toBe(false);
      expect(
        history.some((row) =>
          Object.values(row).some(
            (value) => value === otp || value === JSON.stringify(otp) || value === Number(otp),
          ),
        ),
      ).toBe(false);
      expect(
        await query(
          endpoints.databases.business,
          "SELECT 1 FROM iam.auth_delivery WHERE project_id IS NULL",
        ),
      ).toHaveLength(0);
    } finally {
      await smtp.close();
    }
  },
);
