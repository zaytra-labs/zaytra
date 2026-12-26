import type { PaddleEventData } from "@paddle/paddle-js";
import type { EmbeddedCheckout } from "./checkout";

/** Open the Paddle form over the page. */
export const openPaddle: EmbeddedCheckout = async ({
  checkoutId,
  clientToken,
  sandbox,
  successUrl,
  opening,
  canceled,
}) => {
  const { initializePaddle } = await import("@paddle/paddle-js");
  let finished = false;
  function eventCallback(event: PaddleEventData) {
    if (finished || (event.data?.transaction_id && event.data.transaction_id !== checkoutId)) {
      return;
    }
    if (event.name === "checkout.completed") {
      finished = true;
    }
    if (event.name === "checkout.closed") {
      finished = true;
      canceled();
    }
  }
  const paddle = await initializePaddle({
    token: clientToken,
    environment: sandbox ? "sandbox" : "production",
  });
  if (!paddle) {
    throw Error("Paddle initialization failed");
  }
  paddle.Update({ eventCallback });
  opening();
  paddle.Checkout.open({
    transactionId: checkoutId,
    settings: { variant: "one-page", successUrl, allowLogout: false },
  });
};
