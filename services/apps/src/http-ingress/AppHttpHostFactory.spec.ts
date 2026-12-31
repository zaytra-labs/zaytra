import { instant } from "@zaytra/drizzle-query";
import { describe, expect, it, jest } from "@jest/globals";
import * as serviceConfig from "@zaytra/service-config";
import type { AppManifest } from "@zaytra/app-sdk";

const maxLeaseMs = 60_000;
jest.unstable_mockModule("@zaytra/service-config", () => ({
  ...serviceConfig,
  getServiceConfig: () => ({
    service: { public_http: { max_public_url_lease_ms: maxLeaseMs } },
    global: { environment: "development" },
  }),
}));

const { AppHttpHostFactory } = await import("./AppHttpHostFactory.js");
const { AppContextRunner } = await import("../runtime/AppContextRunner.js");

describe("Public address of an App", () => {
  it("SC-ing3: a term beyond the lease ceiling is rejected before the App calls the provider", async () => {
    const leaseActiveUrl = jest.fn(
      async (_installationId: string, _until: string | null) => "token",
    );
    const runner = new AppContextRunner();
    const http = new AppHttpHostFactory({ leaseActiveUrl } as never).create(
      { code: "greeter", http: { public: true } } as AppManifest,
      runner,
    );
    const provider = jest.fn(async (_callbackUrl: string) => undefined);
    const order = (validUntil: string) =>
      runner.run(
        {
          appCode: "greeter",
          appVersion: "1.0.0",
          organizationId: "organization",
          projectId: "project",
          installationId: "installation",
          grantedScopes: [],
        },
        async () => provider(await http.publicUrl("/callback", { validUntil })),
      );

    await expect(order(new Date(Date.now() + 2 * maxLeaseMs).toISOString())).rejects.toMatchObject({
      code: "APP_HTTP_LEASE_UNAVAILABLE",
      effect: "NOT_APPLIED",
      retryable: false,
    });
    expect(leaseActiveUrl).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();

    // A term within the ceiling is leased exactly as requested.
    const validUntil = new Date(Date.now() + maxLeaseMs / 2).toISOString();
    await order(validUntil);
    expect(leaseActiveUrl).toHaveBeenCalledWith("installation", instant(validUntil));
    expect(provider).toHaveBeenCalledTimes(1);
    expect(provider.mock.calls[0]![0]).toMatch(/\/apps\/greeter\/installation\/token\/callback$/);
  });
});
