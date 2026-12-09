"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Scrolls the list to the active item after keyboard navigation. Mouse hover does not scroll the
 * list: otherwise a partially visible item under the cursor would shift the list and activate its neighbor.
 * Returns a function that the keyboard handler calls together with changing the active item.
 */
export function useScrollActiveOption(
  getOptionId: (index: number) => string,
  activeIndex: number,
  open: boolean,
) {
  const pending = useRef(false);

  useEffect(() => {
    if (!pending.current || !open || activeIndex < 0) {
      return;
    }
    pending.current = false;
    document.getElementById(getOptionId(activeIndex))?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, getOptionId, open]);

  return useCallback(() => {
    pending.current = true;
  }, []);
}
