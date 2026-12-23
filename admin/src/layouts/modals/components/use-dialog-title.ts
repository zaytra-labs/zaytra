"use client";

import { useEffect, useId, useRef } from "react";

/**
 * The stack renders `role="dialog"` without a name of its own: the title rendered inside the modal
 * names it. Put `rootRef` on the modal root and `titleId` on the title element.
 */
export function useDialogTitle() {
  const titleId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = rootRef.current?.closest<HTMLElement>('[role="dialog"]');
    dialog?.setAttribute("aria-labelledby", titleId);
    return () => dialog?.removeAttribute("aria-labelledby");
  }, [titleId]);

  return { rootRef, titleId };
}
