import { describe, expect, it } from "@jest/globals";
import { AppCapabilityError } from "@zaytra/app-sdk";
import { AuthorizationError, KernelError } from "@zaytra/service-runtime";
import { AppRuntimeInvocationError } from "../runtime/AppRuntimeInvocationError.js";
import { structuredAppFailure } from "./capability-error-classification.js";

const route = { installationId: "installation-1" };

describe("structuredAppFailure", () => {
  it("keeps the declared App code, retryability and effect without the message", () => {
    const failure = structuredAppFailure(
      new AppCapabilityError("PROVIDER_REJECTED", {
        retryable: true,
        effect: "NOT_APPLIED",
        message: "postgres://user:password@internal-host",
      }),
      route,
    ) as KernelError;

    expect(failure).toBeInstanceOf(KernelError);
    expect(failure.code).toBe("PROVIDER_REJECTED");
    expect(failure.message).not.toContain("password");
    expect(failure.details).toEqual({
      source: "APP",
      effect: "NOT_APPLIED",
      installationId: "installation-1",
    });
  });

  it("maps runtime unavailability to platform codes", () => {
    const failure = structuredAppFailure(
      new AppRuntimeInvocationError("APP_RUNTIME_UNAVAILABLE"),
      route,
    ) as KernelError;

    expect(failure.code).toBe("APP_RUNTIME_UNAVAILABLE");
    expect(failure.details).toMatchObject({ source: "PLATFORM", effect: "NOT_APPLIED" });
  });

  it("treats an unstructured error as an implementation exception with unknown effect", () => {
    const failure = structuredAppFailure(new Error("boom"), route) as KernelError;

    expect(failure.code).toBe("APP_IMPLEMENTATION_EXCEPTION");
    expect(failure.details).toMatchObject({ source: "PLATFORM", effect: "UNKNOWN" });
  });

  it("forwards authorization errors through nested causes", () => {
    const authorization = new AuthorizationError([], "org.projects", "read");
    const wrapped = new Error("Capability invocation failed", { cause: authorization });

    expect(structuredAppFailure(wrapped, route)).toBe(wrapped);
  });
});
