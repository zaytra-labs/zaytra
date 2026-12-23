"use client";

import { useEffect } from "react";
import { LuArrowLeft, LuCircleAlert } from "react-icons/lu";
import { Button } from "zaytra/admin";
import { geist, geistMono } from "@/fonts/geist";
import { captureAdminError } from "@/observability/sentry";
import "./globals.css";

/** Replaces the root layout after a failed render, so it has no locale and no session. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    captureAdminError(error, "react.render");
  }, [error]);

  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <body>
        <main role="alert" className="mx-auto flex min-h-dvh w-full max-w-xl items-center p-4">
          <div className="flex w-full flex-col items-center gap-4 rounded-xl border border-dashed bg-card p-8 text-center text-sm">
            <h1 className="m-0 flex items-center gap-3 text-3xl font-normal">
              <LuCircleAlert aria-hidden className="size-7" />
              Something went wrong
            </h1>
            <p className="m-0">
              A client error occurred and your request couldn&apos;t be completed.
            </p>
            {error.digest && (
              <code className="w-full rounded-md bg-muted px-3 py-2 text-left font-mono text-xs">
                {error.digest}
              </code>
            )}
            <Button type="button" onClick={() => window.history.back()}>
              <LuArrowLeft aria-hidden />
              Back
            </Button>
          </div>
        </main>
      </body>
    </html>
  );
}
