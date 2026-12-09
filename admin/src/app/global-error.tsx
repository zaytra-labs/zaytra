"use client";

import { captureAdminError } from "@/observability/sentry";
import { useEffect } from "react";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    captureAdminError(error, "react.render");
  }, [error]);

  return (
    <html lang="en">
      <body>
        <main role="alert">
          <h1>Something went wrong</h1>
          <p>Use the diagnostic reference from support if the problem continues.</p>
        </main>
      </body>
    </html>
  );
}
