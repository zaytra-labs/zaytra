"use client";

import { FullLogo } from "@/ui-kit/logo/full-logo";
import { useAdminRuntimeConfig } from "@/runtime-config/provider";

interface IBrandLogoProps {
  /** Logo height in pixels. */
  size: number;
  /** Mark only, without the name: collapsed sidebar and indicators. */
  noText?: boolean;
  theme?: "dark" | "light";
}

/**
 * Product logo from `admin.branding` in zaytra.yml. Without `logo_url` the standard Zaytra logo
 * remains; the mark uses `logo_mark_url`, and without it `logo_url`.
 */
export const BrandLogo = ({ size, noText = false, theme }: IBrandLogoProps) => {
  const { branding } = useAdminRuntimeConfig();
  const url = noText ? (branding.logoMarkUrl ?? branding.logoUrl) : branding.logoUrl;
  if (!url) {
    return <FullLogo size={size} noText={noText} theme={theme} />;
  }
  return (
    // The URL is set by the client configuration at runtime; next/image optimization is not available for it.
    <img
      data-testid={noText ? "short-logo" : "full-logo"}
      src={url}
      alt={branding.productName}
      style={{ height: size, width: "auto", display: "block" }}
    />
  );
};
