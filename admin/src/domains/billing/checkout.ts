import type { StartBillingCheckoutMutation } from "./graphql/generated";
import { openPaddle } from "./paddle-checkout";

export type CheckoutSession = StartBillingCheckoutMutation["billingCheckout"];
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

/** A payment form that a provider opens inside the page. */
export type EmbeddedCheckout = (checkout: {
  checkoutId: string;
  clientToken: string;
  sandbox: boolean;
  successUrl: string;
  /** Call it right before the form opens. */
  opening: () => void;
  canceled: () => void;
}) => Promise<void>;

// A provider with a hosted page needs no entry here.
const embedded: Partial<Record<string, EmbeddedCheckout>> = { paddle: openPaddle };

export async function openCheckout(
  { url, checkoutId, clientToken, sandbox }: CheckoutSession,
  provider: string,
  org: string,
  price: string,
  requestId: string,
  onCancel: (result: CheckoutReturn) => void,
) {
  if (!checkoutId) {
    throw Error("Incomplete checkout session");
  }
  const save = () =>
    sessionStorage.setItem(slot(org, requestId), JSON.stringify({ checkoutId, price }));
  if (url) {
    save();
    window.location.assign(url);
    return;
  }
  const open = embedded[provider];
  if (!open || !clientToken || sandbox == null) {
    throw Error("Payment provider mismatch");
  }
  const success = new URL(location.href);
  success.searchParams.set("billingRequest", requestId);
  success.searchParams.set("billing", "success");
  await open({
    checkoutId,
    clientToken,
    sandbox,
    successUrl: success.href,
    opening: save,
    canceled: () => onCancel({ status: "canceled", requestId, price, checkoutId }),
  });
}
