import {
  SideEffectNotAppliedError,
  isRetryableError,
  isSideEffectNotAppliedError,
  toOperationError,
} from "./errors.js";

describe("SideEffectNotAppliedError", () => {
  it("can request retries without requesting compensation", () => {
    const error = new SideEffectNotAppliedError("target rejected the write", {
      retryable: true,
    });

    expect(isRetryableError(error)).toBe(true);
    expect(isSideEffectNotAppliedError(error)).toBe(true);
  });

  it("recognizes exhausted attempts only when every result confirms no side effect", () => {
    const confirmedFailure = new SideEffectNotAppliedError("target rejected the write", {
      retryable: true,
    });

    expect(isSideEffectNotAppliedError({ errors: [confirmedFailure, confirmedFailure] })).toBe(
      true,
    );
    expect(
      isSideEffectNotAppliedError({
        errors: [confirmedFailure, new Error("connection reset after request")],
      }),
    ).toBe(false);
  });
});

describe("toOperationError", () => {
  it("preserves the code of a serialized error without its prototype", () => {
    expect(
      toOperationError({
        name: "KernelError",
        message: "Ticket cannot be created",
        code: "TICKET_CREATE_NOT_ALLOWED",
      }),
    ).toMatchObject({
      name: "KernelError",
      message: "Ticket cannot be created",
      code: "TICKET_CREATE_NOT_ALLOWED",
      retryable: false,
    });
  });

  it("preserves a legacy machine code carried as a serialized error message", () => {
    expect(toOperationError({ message: "TICKET_CREATE_NOT_ALLOWED" })).toMatchObject({
      message: "TICKET_CREATE_NOT_ALLOWED",
      code: "TICKET_CREATE_NOT_ALLOWED",
      retryable: false,
    });
  });
});

// SC-wed1: the DBOS checkpoint must preserve the structured error policy.
describe("Descriptor serialization", () => {
  it("keeps details after a JSON round-trip", () => {
    const details = {
      providerError: {
        code: "PROVIDER_AUTHENTICATION",
        disposition: "AWAIT_CONFIGURATION",
        effect: "NOT_APPLIED",
      },
    };
    const error = Object.assign(new Error("safe"), {
      code: "PROVIDER_AUTHENTICATION",
      retryable: false,
      details,
    });
    expect(JSON.parse(JSON.stringify(toOperationError(error))).details).toEqual(details);
  });
});
