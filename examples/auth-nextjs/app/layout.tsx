import type { ReactNode } from "react";
import { SignedIn, SignedOut, UserButton } from "@zaytra/auth/react";
import { Providers } from "./providers";
import "./globals.css";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <header className="flex items-center justify-between border-b px-6 py-3">
            <a href="/" className="font-semibold">
              Acme
            </a>
            <SignedIn>
              <UserButton showName />
            </SignedIn>
            <SignedOut>
              <a href="/sign-in" className="text-sm font-medium">
                Sign in
              </a>
            </SignedOut>
          </header>
          {children}
        </Providers>
      </body>
    </html>
  );
}
