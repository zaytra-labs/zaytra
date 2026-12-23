"use client";

import { useEffect, useState } from "react";

/**
 * Returns focus to the element from which the stack modal was opened, after the modal is removed.
 *
 * The stack dialog does not return focus itself (`onCloseAutoFocus` is prevented): otherwise, after the close
 * animation it would override focus that the opening code has already moved (for example, the filter picker
 * moves focus to the input field after confirmation). So focus is restored only if it
 * was lost: it stayed on `body` after the modal was removed. Modals restored from the URL open
 * without a focused element and do not return focus; a trigger removed from the DOM is skipped too.
 */
export function useRestoreFocus() {
  const [returnTarget] = useState(() =>
    typeof document === "undefined" ? null : document.activeElement,
  );

  useEffect(
    () => () => {
      if (!(returnTarget instanceof HTMLElement) || returnTarget === document.body) {
        return;
      }
      // The modal content is removed together with the portal; focus is checked after that.
      requestAnimationFrame(() => {
        const active = document.activeElement;
        const lost = !active || active === document.body;
        if (lost && returnTarget.isConnected) {
          returnTarget.focus({ preventScroll: true });
        }
      });
    },
    [returnTarget],
  );
}
