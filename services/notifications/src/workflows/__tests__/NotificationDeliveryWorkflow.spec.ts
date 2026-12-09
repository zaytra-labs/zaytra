import { providerAcceptsChannel } from "../NotificationDeliveryWorkflow.js";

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
