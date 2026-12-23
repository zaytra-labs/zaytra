import { Spinner } from "zaytra/admin";

/** Blocking loader over the whole page: a dimmed overlay with a centered spinner. */
export function FullscreenSpinner() {
  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/45"
      aria-busy="true"
    >
      <Spinner className="size-8 text-white" />
    </div>
  );
}
