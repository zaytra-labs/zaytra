"use client";

import type { ReactNode } from "react";
import { BrandLogo } from "@/shared/components/brand-logo";
import { useAdminRuntimeConfig } from "@/runtime-config/provider";
import { PixelField } from "./pixel-field";

const styles = {
  root: "grid min-h-screen bg-background text-foreground lg:grid-cols-2",
  // The panel is dark in both themes: the `dark` class switches the tokens for its content.
  brand: "dark relative hidden overflow-hidden bg-background p-10 text-foreground lg:block",
  product: "relative flex items-center gap-2 text-lg font-medium",
  // A customer logo is drawn for a light background.
  mark: "flex rounded-md bg-white p-1",
  main: "flex min-w-0 items-center justify-center px-4 py-8 sm:px-8",
};

/** The screen of sign-in, recovery and onboarding: the brand panel and the form next to it. */
export function SplitScreen({ children }: { children?: ReactNode }) {
  const { branding } = useAdminRuntimeConfig();
  const customLogo = branding.logoMarkUrl ?? branding.logoUrl;
  return (
    <div className={styles.root}>
      <aside className={styles.brand}>
        <PixelField />
        <div className={styles.product}>
          {customLogo ? (
            <>
              <span className={styles.mark}>
                <BrandLogo size={24} noText />
              </span>
              {branding.productName}
            </>
          ) : (
            <BrandLogo size={19} />
          )}
        </div>
      </aside>
      <main className={styles.main}>{children}</main>
    </div>
  );
}
