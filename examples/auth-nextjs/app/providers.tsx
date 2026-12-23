"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { ZaytraAuthProvider } from "@zaytra/auth/react";

export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <ZaytraAuthProvider appName="Acme" navigate={(url) => router.push(url)}>
      {children}
    </ZaytraAuthProvider>
  );
}
