"use client";

import { SplitScreen } from "@/shared/components/split-screen";
import { AuthGuard } from "../components/auth-guard";

const styles = {
  content: "w-full max-w-100",
};

/**
 * Layout for auth pages (sign-in, sign-up, etc.)
 * Recovery pages can also be opened while signed in.
 */
export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <SplitScreen>
      <AuthGuard>
        <div className={styles.content}>{children}</div>
      </AuthGuard>
    </SplitScreen>
  );
}
