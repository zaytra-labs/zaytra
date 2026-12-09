import { describe, expect, it } from "@jest/globals";
import { AppCapabilityContractRegistry } from "@zaytra/app-sdk";
import type { ServiceDeclaration } from "@zaytra/service-config";
import { collectAppCapabilityContracts } from "./AppCapabilityContracts.js";

const contract = {
  key: "notifications",
  routingMode: "broadcast",
  operations: ["deliver", "getCapabilities"],
} as const;

describe("capability contracts", () => {
  it("collects contracts every service declaration publishes", () => {
    const declarations = [
      { service: "notifications", contributions: { appCapabilities: [contract] } },
      { service: "iam" },
    ] as unknown as ServiceDeclaration[];
    expect(collectAppCapabilityContracts(declarations)).toEqual([contract]);
  });

  it("SC-cap4: reports a violation of the owner's contract", () => {
    const registry = new AppCapabilityContractRegistry([contract]);
    expect(
      registry.violations({
        capabilities: [
          { key: "notifications", routingMode: "single", operations: { send: "send" } },
          { key: "unknown", routingMode: "single", operations: { anything: "anything" } },
        ],
      }),
    ).toEqual([
      "notifications: routingMode must be broadcast",
      'notifications: unknown operation "send"',
    ]);
  });

  it("rejects a contract registered twice and serving operations outside the contract", () => {
    expect(() => new AppCapabilityContractRegistry([contract, contract])).toThrow(
      "registered twice",
    );
    expect(
      () =>
        new AppCapabilityContractRegistry([{ ...contract, serving: { SERVICING: ["reconcile"] } }]),
    ).toThrow("not a contract operation");
  });
});
