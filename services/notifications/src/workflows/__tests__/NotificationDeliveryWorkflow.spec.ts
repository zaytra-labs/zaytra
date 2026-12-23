import { jest } from "@jest/globals";
import {
  protectedCompletion,
  providerAcceptsChannel,
  runProtectedDelivery,
} from "../NotificationDeliveryWorkflow.js";

describe("NotificationDeliveryWorkflow channel routes", () => {
  it("skips a provider that does not declare the channel (SC-d7pd)", () => {
    expect(providerAcceptsChannel({ channels: ["EMAIL"] }, "SMS")).toBe(false);
    expect(providerAcceptsChannel({ channels: ["SMS"] }, "SMS")).toBe(true);
  });

  it("keeps a provider whose capabilities declare no channel list", () => {
    expect(providerAcceptsChannel(undefined, "SMS")).toBe(true);
    expect(providerAcceptsChannel(null, "EMAIL")).toBe(true);
    expect(providerAcceptsChannel({}, "EMAIL")).toBe(true);
  });
});

describe("Protected content ownership and completion", () => {
  it("SC-d9s9 only sends the delivery ID after binding", () => {
    const input = {
      projectId: "project",
      organizationId: "org",
      deliveryId: "delivery",
      protectedContent: {
        reference: "proof",
        purpose: "change" as const,
        realmId: "realm",
        applicationId: "app",
        expiresAt: new Date().toISOString(),
      },
    };
    expect(protectedCompletion(input, "unbound")).toEqual({
      projectId: "project",
      reference: "proof",
      delivered: false,
    });
    for (const result of ["delivered", "failed"] as const) {
      expect(protectedCompletion(input, result)).toEqual({
        projectId: "project",
        reference: "proof",
        deliveryId: "delivery",
        delivered: result === "delivered",
      });
    }
  });
  function steps() {
    return {
      bind: jest.fn(async () => true),
      deliver: jest.fn(async (dispatch: () => void) => {
        dispatch();
        return { status: "ACCEPTED" };
      }),
      fail: jest.fn(async (_status: string, _code: string) => {}),
      finish: jest.fn(async (_delivered: boolean) => {}),
    };
  }
  it("SC-d9s9 does not finalize another delivery or an unbound reference after a refusal", async () => {
    const work = steps();
    work.bind.mockResolvedValue(false);
    expect(await runProtectedDelivery(work)).toEqual({ status: "FAILED_PERMANENT" });
    expect(work.deliver).not.toHaveBeenCalled();
    expect(work.fail).toHaveBeenCalledWith("FAILED_PERMANENT", "PROTECTED_CONTENT_UNAVAILABLE");
    expect(work.finish).not.toHaveBeenCalled();
    work.fail.mockRejectedValue(new Error("Unavailable"));
    await expect(runProtectedDelivery(work)).rejects.toThrow("Unavailable");
    expect(work.finish).not.toHaveBeenCalled();
  });

  it.each(["bind", "discovery", "provider"] as const)(
    "SC-d9s9 closes a matching binding after interruption during %s",
    async (phase) => {
      const work = steps();
      const unknown = phase === "provider";
      if (phase === "bind") {
        work.bind.mockRejectedValue(new Error("Reply lost"));
      } else {
        work.deliver.mockImplementation(async (dispatch) => {
          if (unknown) {
            dispatch();
          }
          throw new Error("Interrupted");
        });
      }
      const status = unknown ? "UNKNOWN" : "FAILED_PERMANENT";
      expect(await runProtectedDelivery(work)).toEqual({ status });
      expect(work.finish).toHaveBeenCalledTimes(1);
      expect(work.finish).toHaveBeenCalledWith(unknown);
      expect(work.fail).toHaveBeenCalledWith(
        status,
        phase === "bind" ? "PROTECTED_BIND_FAILED" : "PROTECTED_DELIVERY_INTERRUPTED",
      );
    },
  );

  it("retains a potentially delivered proof even if recording the failure throws", async () => {
    const work = steps();
    work.deliver.mockImplementation(async (dispatch) => {
      dispatch();
      throw new Error("No response");
    });
    work.fail.mockRejectedValue(new Error("Unavailable"));
    await expect(runProtectedDelivery(work)).rejects.toThrow("Unavailable");
    expect(work.finish).toHaveBeenCalledWith(true);
  });

  it.each(["ACCEPTED", "DELIVERED", "UNKNOWN", "FAILED_PERMANENT", "DEAD", "BLOCKED_NO_PROVIDER"])(
    "finishes a bound %s once",
    async (status) => {
      const work = steps();
      work.deliver.mockResolvedValue({ status });
      expect(await runProtectedDelivery(work)).toEqual({ status });
      expect(work.finish).toHaveBeenCalledTimes(1);
      expect(work.finish).toHaveBeenCalledWith(
        ["ACCEPTED", "DELIVERED", "UNKNOWN"].includes(status),
      );
    },
  );
});
