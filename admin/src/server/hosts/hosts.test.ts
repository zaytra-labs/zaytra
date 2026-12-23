import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { AdminAuthConfig, OpsAuthConfig } from "@zaytra/service-config/admin-shell";
import { opsConfigForHost, surfaceForHost } from "./index";

const tenant = {
  origin: "https://admin.example.test",
  clientId: "zaytra-admin",
} as AdminAuthConfig;
const ops = {
  origin: "https://ops.example.test",
  clientId: "zaytra-ops",
  gatewayToken: randomBytes(32).toString("base64url"),
} as OpsAuthConfig;

describe("host surfaces", () => {
  it("SC-o9c1 reads Ops credentials only for a request on the declared Ops host", () => {
    const read = vi.fn(() => ops);
    const declared = () => ops.origin;
    expect(opsConfigForHost("admin.example.test", read, declared)).toBeNull();
    expect(opsConfigForHost(null, read, declared)).toBeNull();
    expect(opsConfigForHost("ops.example.test:8443", read, declared)).toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(opsConfigForHost("ops.example.test", read, declared)).toBe(ops);
    // A host that differs only in case, a trailing dot or the default port is still the Ops host.
    for (const host of ["OPS.EXAMPLE.TEST", "ops.example.test.", "ops.example.test:443"]) {
      expect(opsConfigForHost(host, read, declared)).toBe(ops);
    }
    expect(opsConfigForHost("ops.example.test", read, () => undefined)).toBeNull();
  });

  it("SC-o9c1 selects the Ops client only on its host", () => {
    const resolve = (host: string | null) => (host === "ops.example.test" ? ops : null);
    expect(surfaceForHost("ops.example.test", () => tenant, resolve)).toEqual({
      kind: "ops",
      config: ops,
    });
    expect(surfaceForHost("admin.example.test", () => tenant, resolve)).toEqual({
      kind: "tenant",
      config: tenant,
    });
    expect(surfaceForHost(null, () => tenant, resolve)).toEqual({ kind: "tenant", config: tenant });
  });
});
