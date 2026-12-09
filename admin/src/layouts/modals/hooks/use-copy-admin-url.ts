"use client";

import { useCallback, useContext } from "react";
import { ModalStackContext } from "../context/context";
import { useModalStackStore } from "../store/modals";
import { createAdminUrl } from "../url/admin-url";

export function useCopyAdminUrl() {
  const context = useContext(ModalStackContext);

  return useCallback(() => {
    const items = context ? useModalStackStore.getState().items : [];
    const url = createAdminUrl(new URL(window.location.href), items);
    return navigator.clipboard.writeText(url);
  }, [context]);
}
