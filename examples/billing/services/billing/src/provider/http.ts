import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { ServiceHttpOptions } from "zaytra/service";
import { providerEvent, type MockProvider } from "./MockProvider.js";
import { receive } from "../intake.js";
import { assertOwner } from "./owner.js";

const labels = {
  checkout: "Start Pro for $29.00 per month",
  portal: "Stop renewal at the end of the paid period",
  payment: "Pay the outstanding invoices shown by the provider",
};
export const mockHttp: NonNullable<ServiceHttpOptions["plugins"]>[number] = async (
  app,
  runtime,
) => {
  const provider: MockProvider = runtime.services.provider;
  const broker = runtime.broker;
  const instance = broker.getWorkflowRegistry().instanceId;
  app.addHook("onRequest", async (_request, reply) => {
    reply
      .header("cache-control", "no-store")
      .header("referrer-policy", "no-referrer")
      .header(
        "content-security-policy",
        "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
      );
  });

  // Simulate an authenticated provider webhook. The event id and charge id have independent lifetimes.
  app.post("/mock/webhooks", { bodyLimit: 8192 }, async (request, reply) => {
    const expected = Buffer.from("Bearer " + runtime.config.webhookSecret);
    const received = Buffer.from(request.headers.authorization ?? "");
    if (expected.length !== received.length || !timingSafeEqual(expected, received))
      return reply.code(403).send();
    const event = providerEvent.safeParse(request.body);
    if (!event.success) return reply.code(400).send();
    await provider.record(instance, event.data);
    await receive(broker, {
      instance,
      source: "mock",
      id: event.data.organizationId + "/" + event.data.id,
      org: event.data.organizationId,
    });
    return reply.code(202).send({ accepted: true });
  });

  // No management mode, amount, return URL or organization is accepted from a session form.
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string" },
    (_request, body, done) => done(null, body),
  );
  app.route({
    method: ["GET", "POST"],
    url: "/mock/session/:token",
    bodyLimit: 256,
    async handler(request, reply) {
      try {
        const { token } = z.object({ token: z.uuid() }).parse(request.params);
        const session = await provider.session(token);
        if (session.instance !== instance) return reply.code(403).send();
        await assertOwner(broker, session.org, session.owner, session.purpose);
        if (request.method === "POST") {
          if (request.headers.origin !== provider.origin) return reply.code(403).send();
          await provider.redeem(token);
          await receive(broker, {
            instance,
            source: "mock",
            id: "session/" + token,
            org: session.org,
          });
          return reply
            .type("text/plain")
            .send("Recorded. Return to Zaytra while the provider reconciles.");
        }
        const data = await provider.current(session);
        const due =
          data?.charges
            .filter((c) => session.chargeIds.includes(c.id) && c.status === "due")
            .reduce((sum, c) => sum + c.amountMinor, 0) ?? 0;
        const amount = session.purpose === "payment" ? " · $" + (due / 100).toFixed(2) : "";
        return reply.type("text/html").send(`<!doctype html><html lang="en"><meta charset="utf-8">
          <title>Demo provider</title><h1>Demo provider</h1><p>No real money will be charged.</p>
          <form method="post"><button>${labels[session.purpose]}${amount}</button></form></html>`);
      } catch (error) {
        if (error instanceof z.ZodError) return reply.code(400).send();
        if (error instanceof Error && ["FORBIDDEN", "Session unavailable"].includes(error.message))
          return reply.code(403).send();
        return reply.code(503).send();
      }
    },
  });
};
