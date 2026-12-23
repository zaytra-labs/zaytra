import type { ComponentProps } from "react";
import { EmptyState } from "zaytra/admin";

/** State that replaces the whole page, shell included: an unknown address or no access. */
export function FullPageState(
  props: Pick<ComponentProps<typeof EmptyState>, "icon" | "title" | "description" | "action">,
) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md items-center p-4">
      <EmptyState className="w-full p-10" {...props} />
    </main>
  );
}
