import { instantSchema } from "@zaytra/drizzle-query/validation";
import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { AsyncLocalStorage } from "node:async_hooks";
import {
  parseFragment,
  serialize,
  html,
  defaultTreeAdapter,
  type DefaultTreeAdapterTypes,
} from "parse5";
import { compactDecrypt, exportJWK, generateKeyPair } from "jose";
import type { Notifications } from "@zaytra/broker-contracts";
import { KernelError, type BrokerAppContext, type ServiceBroker } from "@zaytra/service-runtime";

type Delivery = Notifications.NotificationDeliveryInput;
interface Permit {
  installationId: string;
  delivery: Delivery;
  used: boolean;
}
// The local broker crosses the App boundary *before* opening the sealed response.
// A direct App action or a nested invocation has no live admission from Notifications.
const admission = new AsyncLocalStorage<Permit>();

export function isProtectedNotification(value: unknown): value is Delivery {
  return Boolean((value as Delivery | undefined)?.metadata?.protectedContent);
}

export function withProtectedNotification<T>(
  installationId: string,
  delivery: Delivery,
  invoke: () => Promise<T>,
) {
  return admission.run({ installationId, delivery, used: false }, invoke);
}

function safeError(kind: "TEMPORARY" | "PERMANENT" | "UNKNOWN") {
  // Only domain errors preserve the safe retry decision across the HTTP broker.
  const safeToRetry = kind === "TEMPORARY";
  return new KernelError(
    "Protected notification delivery failed",
    "PROTECTED_NOTIFICATION_FAILED",
    { kind, safeToRetry },
    { retryable: safeToRetry },
  );
}

function substituteText(body: string, marker: string, value: string) {
  return body.replaceAll(marker, (_matched, index: number) => {
    const before = body[index - 1] ?? "";
    const after = body[index + marker.length] ?? "";
    if ((before && !/[\s>(]/u.test(before)) || (after && !/[\s<).,!]/u.test(after))) {
      throw safeError("PERMANENT");
    }
    return value;
  });
}

// Never materialize in raw text, inert markup, foreign content or embedded documents.
const excluded = new Set([
  "style",
  "script",
  "title",
  "textarea",
  "xmp",
  "iframe",
  "noscript",
  "noembed",
  "noframes",
  "plaintext",
  "template",
  "object",
  "embed",
]);

function substituteHtml(source: string, marker: string, value: string, code: boolean): string {
  const count = source.split(marker).length - 1;
  if (!count) {
    return source;
  }
  const fragment = parseFragment(source, {
    onParseError: () => {
      throw safeError("PERMANENT");
    },
  });
  const pending: DefaultTreeAdapterTypes.ChildNode[] = [...fragment.childNodes];
  let replaced = 0;
  while (pending.length) {
    const node = pending.pop()!;
    if (defaultTreeAdapter.isTextNode(node)) {
      replaced += node.value.split(marker).length - 1;
      node.value = substituteText(node.value, marker, value);
      continue;
    }
    if (
      !defaultTreeAdapter.isElementNode(node) ||
      node.namespaceURI !== html.NS.HTML ||
      excluded.has(node.tagName)
    ) {
      continue;
    }
    for (const attr of node.attrs) {
      if (!attr.value.includes(marker)) {
        continue;
      }
      if (
        code ||
        node.tagName !== "a" ||
        attr.name !== "href" ||
        attr.namespace ||
        attr.value !== marker
      ) {
        throw safeError("PERMANENT");
      }
      attr.value = value;
      replaced += 1;
    }
    pending.push(...node.childNodes);
  }
  // Also reject references hidden in comments, parser-discarded attributes or excluded nodes.
  if (replaced !== count) {
    throw safeError("PERMANENT");
  }
  return serialize(fragment);
}

function materialize(delivery: Delivery, secret: string): Delivery {
  const { reference, purpose } = delivery.metadata.protectedContent!;
  const code = purpose === "email_otp" || purpose === "phone_otp";
  const marker = code ? reference : "https://delivery.invalid/" + reference;
  if ((code && !/^\d{6}$/u.test(secret)) || (!code && !/^https?:\/\/[^\s"'<>]+$/u.test(secret))) {
    throw safeError("PERMANENT");
  }
  if (
    !delivery.text.includes(marker) &&
    !(delivery.channel === "EMAIL" && delivery.html?.includes(marker))
  ) {
    throw safeError("PERMANENT");
  }
  const text = substituteText(delivery.text, marker, secret);
  if (delivery.channel === "SMS") {
    return { ...delivery, text };
  }
  return {
    ...delivery,
    text,
    html: delivery.html ? substituteHtml(delivery.html, marker, secret, code) : delivery.html,
  };
}

/** Only the last, non-durable provider call sees the clear value. */
export async function deliverProtectedNotification<TResult>(
  broker: ServiceBroker,
  context: Readonly<BrokerAppContext>,
  delivery: Delivery,
  invoke: (input: Delivery) => TResult | Promise<TResult>,
): Promise<TResult> {
  const permit = admission.getStore();
  const content = delivery.metadata.protectedContent!;
  const expiry = instantSchema.safeParse(content.expiresAt);
  if (
    !permit ||
    permit.used ||
    permit.delivery !== delivery ||
    permit.installationId !== context.installationId ||
    delivery.projectId !== context.projectId ||
    !context.organizationId ||
    delivery.idempotencyKey !== delivery.deliveryId + ":" + context.installationId ||
    (delivery.channel === "EMAIL" && delivery.to.length !== 1) ||
    !expiry.success ||
    expiry.data <= fromEpochMilliseconds(Date.now())
  ) {
    throw safeError("PERMANENT");
  }
  permit.used = true;
  let message: Delivery;
  try {
    const { publicKey, privateKey } = await generateKeyPair("ECDH-ES", { crv: "P-256" });
    const { x, y } = await exportJWK(publicKey);
    const request: Notifications.SealNotificationContent = {
      ...content,
      publicKey: { kty: "EC", crv: "P-256", x: x!, y: y! },
      organizationId: context.organizationId,
      projectId: context.projectId,
      installationId: context.installationId,
      deliveryId: delivery.deliveryId,
      notificationKey: delivery.notificationKey,
      channel: delivery.channel,
      recipient: delivery.channel === "EMAIL" ? delivery.to[0]!.email : delivery.to,
    };
    const result = await broker.call<{ sealed: string | null }>("iam.sealAuthDelivery", request);
    if (!result.sealed) {
      throw safeError("PERMANENT");
    }
    const { plaintext, protectedHeader } = await compactDecrypt(result.sealed, privateKey, {
      keyManagementAlgorithms: ["ECDH-ES"],
      contentEncryptionAlgorithms: ["A256GCM"],
    });
    if (
      protectedHeader.kid !== delivery.idempotencyKey ||
      fromEpochMilliseconds(Date.now()) >= expiry.data
    ) {
      throw safeError("PERMANENT");
    }
    try {
      message = materialize(delivery, new TextDecoder("utf-8", { fatal: true }).decode(plaintext));
    } finally {
      plaintext.fill(0);
    }
  } catch (error) {
    const details = (error as { details?: { kind?: string } })?.details;
    throw safeError(details?.kind === "PERMANENT" ? "PERMANENT" : "TEMPORARY");
  }
  try {
    const receipt = (await invoke(message)) as Notifications.NotificationDeliveryReceipt;
    const state = ["ACCEPTED", "DELIVERED", "REJECTED", "UNKNOWN", "UNSUPPORTED"].includes(
      receipt?.state,
    )
      ? receipt.state
      : "UNKNOWN";
    return { state, providerCode: context.appCode } as TResult;
  } catch (error) {
    const details = (
      error as { details?: { safeToRetry?: boolean; acceptedByProvider?: boolean; kind?: string } }
    )?.details;
    if (details?.acceptedByProvider || details?.kind === "UNKNOWN") {
      throw safeError("UNKNOWN");
    }
    if (typeof details?.safeToRetry !== "boolean") {
      throw safeError("UNKNOWN");
    }
    throw safeError(details.safeToRetry ? "TEMPORARY" : "PERMANENT");
  }
}
