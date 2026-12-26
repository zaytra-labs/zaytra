import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdminRuntimeConfigProvider } from "@/runtime-config/provider";
import type { AdminBranding, AdminRuntimeConfig } from "@/runtime-config/types";
import { SplitScreen } from "../split-screen";
import { BrandLogo } from "./brand-logo";

function renderBrand(branding: Partial<AdminBranding> = {}) {
  const config: AdminRuntimeConfig = {
    surface: "tenant",
    environment: "test",
    version: "test",
    graphql: { endpoint: "/graphql" },
    assetOrigins: [],
    branding: { theme: {}, productName: "Zaytra", ...branding },
  };
  return renderToStaticMarkup(
    <AdminRuntimeConfigProvider config={config}>
      <SplitScreen>
        <BrandLogo size={32} noText />
      </SplitScreen>
    </AdminRuntimeConfigProvider>,
  );
}

describe("Admin branding", () => {
  it("uses the website mark on both sides and the wordmark only on the brand panel", () => {
    const html = renderBrand();
    expect(html.match(/viewBox="0 0 147 154"/g)).toHaveLength(2);
    expect(html.match(/>zaytra</g)).toHaveLength(1);
    expect(html).toContain('data-testid="short-logo"');
  });

  it("preserves the configured name when no image is supplied", () => {
    expect(renderBrand({ productName: "Example Co" })).toContain(">Example Co<");
  });

  it("prefers the customer's mark on both sides and falls back to the full image", () => {
    const brand = { productName: "Example Co", logoUrl: "/full.svg" };
    const html = renderBrand({ ...brand, logoMarkUrl: "/mark.svg" });
    expect(html.match(/src="\/mark\.svg"/g)).toHaveLength(2);
    expect(html).toContain(">Example Co<");
    expect(renderBrand(brand).match(/src="\/full\.svg"/g)).toHaveLength(2);
  });
});
