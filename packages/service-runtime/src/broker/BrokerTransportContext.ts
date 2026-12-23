/** W3C transport carrier, independent of any tracing SDK. Never used as metric labels. */
export interface BrokerTransportContext {
  readonly traceparent?: string;
  readonly tracestate?: string;
}
export function normalizeBrokerTransportContext(
  value: unknown,
): BrokerTransportContext | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const input = value as Record<string, unknown>;
  if (
    typeof input.traceparent !== "string" ||
    !/^00-(?!0{32}-)[a-f0-9]{32}-(?!0{16}-)[a-f0-9]{16}-[a-f0-9]{2}$/.test(input.traceparent)
  ) {
    return undefined;
  }
  return Object.freeze({
    traceparent: input.traceparent,
    ...(typeof input.tracestate === "string" &&
    input.tracestate.length <= 512 &&
    /^[\x20-\x7e]*$/.test(input.tracestate)
      ? { tracestate: input.tracestate }
      : {}),
  });
}
