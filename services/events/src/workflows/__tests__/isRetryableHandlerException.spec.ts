import { isRetryableHandlerException } from "../EventDeliveryWorkflow.js";

describe("isRetryableHandlerException", () => {
  it("retries an unknown remote exception that the broker marked non-retryable", () => {
    const remote = {
      name: "BrokerRemoteError",
      message: "Broker operation failed",
      retryable: false,
    };
    expect(isRetryableHandlerException(remote, "BROKER_INTERNAL_ERROR")).toBe(true);
  });

  it("retries a local exception that states no verdict", () => {
    expect(isRetryableHandlerException(new Error("boom"), undefined)).toBe(true);
  });

  it("keeps the verdict of an error that states it", () => {
    const domain = { name: "KernelError", message: "rejected", retryable: false };
    expect(isRetryableHandlerException(domain, "DOCUMENT_NOT_FOUND")).toBe(false);
    const protocol = { name: "BrokerRemoteError", message: "too large", retryable: false };
    expect(isRetryableHandlerException(protocol, "BROKER_PROTOCOL_ERROR")).toBe(false);
  });

  it("does not retry validation and authorization failures", () => {
    expect(isRetryableHandlerException({ name: "ValidationError", message: "x" }, undefined)).toBe(
      false,
    );
    expect(
      isRetryableHandlerException({ name: "AuthorizationError", message: "x" }, undefined),
    ).toBe(false);
  });
});
