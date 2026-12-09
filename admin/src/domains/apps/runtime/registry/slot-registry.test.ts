import { beforeEach, describe, expect, it } from "vitest";
import { slotRegistry } from "./slot-registry";

describe("SlotRegistry", () => {
  beforeEach(() => slotRegistry.replace([]));

  it("selects only contributions belonging to the target App", () => {
    slotRegistry.replace([
      {
        owner: "app:app-one@1.0.0:app-one-installation",
        extensionKey: "app:app-one",
        descriptor: {
          id: "app-one-widget",
          slot: "host.provider-slot",
          module: "./AppOneWidget",
          order: 100,
          requiredScopes: [],
          providerCodes: ["provider-one"],
        },
      },
      {
        owner: "app:another-provider-app@1.0.0:other-installation",
        extensionKey: "app:another-provider-app",
        descriptor: {
          id: "other-widget",
          slot: "host.provider-slot",
          module: "./OtherWidget",
          order: 100,
          requiredScopes: [],
          providerCodes: ["other-provider"],
        },
      },
    ]);

    expect(
      slotRegistry
        .forSlot("host.provider-slot", "provider-one")
        .map(({ extensionKey }) => extensionKey),
    ).toEqual(["app:app-one"]);
  });

  it("keeps multi-contribution sections in deterministic order", () => {
    slotRegistry.replace([
      {
        owner: "app:zeta@1.0.0:zeta-installation",
        extensionKey: "app:zeta",
        descriptor: {
          id: "zeta-section",
          slot: "host.sections",
          module: "./ZetaSection",
          order: 200,
          requiredScopes: [],
          providerCodes: [],
        },
      },
      {
        owner: "app:alpha@1.0.0:alpha-installation",
        extensionKey: "app:alpha",
        descriptor: {
          id: "alpha-section",
          slot: "host.sections",
          module: "./AlphaSection",
          order: 100,
          requiredScopes: [],
          providerCodes: [],
        },
      },
    ]);

    expect(slotRegistry.forSlot("host.sections").map(({ descriptor }) => descriptor.id)).toEqual([
      "alpha-section",
      "zeta-section",
    ]);
  });
});
