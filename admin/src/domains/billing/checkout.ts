import type { PaddleEventData } from "@paddle/paddle-js";
import type { StartBillingCheckoutMutation } from "./graphql/generated";

type Session = StartBillingCheckoutMutation["billingCheckout"];
export type CheckoutReturn = {
  status: "success" | "canceled";
  requestId: string;
  price: string;
  checkoutId: string;
};

function slot(org: string, request: string) {
  return "billing.checkout." + org + "." + request;
}

// A return URL is a navigation hint. Only the server can confirm the payment.
export function readReturn(org: string): CheckoutReturn | null {
  const params = new URLSearchParams(location.search);
  const status = params.get("billing");
  const requestId = params.get("billingRequest");
  if (!requestId || (status !== "success" && status !== "canceled")) {
    return null;
  }
  try {
    const data = JSON.parse(sessionStorage.getItem(slot(org, requestId)) ?? "null");
    if (typeof data?.checkoutId === "string" && typeof data?.price === "string") {
      return { status, requestId, checkoutId: data.checkoutId, price: data.price };
    }
  } catch {
    // A missing browser session leaves the account view available.
  }
  return null;
}

export function forgetReturn(org: string, requestId: string) {
  const url = new URL(location.href);
  if (url.searchParams.get("billingRequest") === requestId) {
    url.searchParams.delete("billingRequest");
    url.searchParams.delete("billing");
    history.replaceState(history.state, "", url);
  }
  sessionStorage.removeItem(slot(org, requestId));
}

type CheckoutTarget =
  | { kind: "redirect"; id: string; url: string }
  | { kind: "paddle"; id: string; token: string; sandbox: boolean };

function target(session: Session, provider: string): CheckoutTarget {
  if (provider === "stripe" && session.url && session.checkoutId) {
    return { kind: "redirect", id: session.checkoutId, url: session.url };
  }
  if (
    provider === "paddle" &&
    session.clientToken &&
    session.transactionId &&
    session.sandbox != null
  ) {
    return {
      kind: "paddle",
      id: session.transactionId,
      token: session.clientToken,
      sandbox: session.sandbox,
    };
  }
  throw Error("Payment provider mismatch");
}

export async function openCheckout(
  session: Session,
  provider: string,
  org: string,
  price: string,
  requestId: string,
  onCancel: (result: CheckoutReturn) => void,
) {
  const checkout = target(session, provider);
  const checkoutId = checkout.id;
  const save = () =>
    sessionStorage.setItem(slot(org, requestId), JSON.stringify({ checkoutId, price }));
  if (checkout.kind === "redirect") {
    save();
    window.location.assign(checkout.url);
    return;
  }
  const { initializePaddle } = await import("@paddle/paddle-js");
  const url = new URL(location.href);
  url.searchParams.set("billingRequest", requestId);
  url.searchParams.set("billing", "success");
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
      onCancel({ status: "canceled", requestId, price, checkoutId });
    }
  }
  const paddle = await initializePaddle({
    token: checkout.token,
    environment: checkout.sandbox ? "sandbox" : "production",
  });
  if (!paddle) {
    throw Error("Paddle initialization failed");
  }
  paddle.Update({ eventCallback });
  save();
  paddle.Checkout.open({
    transactionId: checkoutId,
    settings: { variant: "one-page", successUrl: url.href, allowLogout: false },
  });
}
