import { createServer } from "node:http";
import { buffer } from "node:stream/consumers";

/**
 * Stands between the Stripe CLI and Billing. A test can hold the signed deliveries of one customer
 * to lose, repeat or reorder them: PUT starts, GET lists and DELETE ends the hold.
 */
export async function openStripeRelay(target) {
  const held = new Map();

  async function deliver(request, body) {
    const signature = request.headers["stripe-signature"];
    const { type, data } = JSON.parse(body);
    const waiting = held.get(data.object.customer);
    if (waiting) {
      waiting.push({ type, signature, body: body.toString() });
      return 204;
    }
    const response = await fetch(target, {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signature },
      body,
    });
    return response.status;
  }

  const server = createServer(async (request, response) => {
    const customer = request.url.slice(1);
    try {
      if (request.method === "POST") {
        response.writeHead(await deliver(request, await buffer(request))).end();
      } else if (request.method === "PUT") {
        held.set(customer, []);
        response.writeHead(204).end();
      } else if (request.method === "DELETE") {
        held.delete(customer);
        response.writeHead(204).end();
      } else {
        response
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify(held.get(customer) ?? []));
      }
    } catch (error) {
      response.writeHead(502).end(String(error));
    }
  });
  await new Promise((accept, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", accept),
  );
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    async close() {
      server.closeAllConnections();
      await new Promise((accept) => server.close(accept));
    },
  };
}
