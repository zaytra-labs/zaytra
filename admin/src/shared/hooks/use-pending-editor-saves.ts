"use client";

import { useCallback, useMemo, useRef } from "react";

export interface IPendingEditorSaves {
  /** The editor's `onSavePending` callback for field `key` */
  register: (key: string) => (save: Promise<void>) => void;
  /** Blurs and waits until all editors have written to the form; called before submit */
  flush: () => Promise<void>;
}

/**
 * The editor writes changes to the form asynchronously (`saver.save()`), so submit must
 * wait for pending saves, otherwise the previous text goes into the form.
 */
export function usePendingEditorSaves(): IPendingEditorSaves {
  const savesRef = useRef(new Map<string, Promise<void>>());
  // The per-key callback is stable across renders: Editor must not recreate its handlers
  const callbacksRef = useRef(new Map<string, (save: Promise<void>) => void>());

  const register = useCallback((key: string) => {
    let callback = callbacksRef.current.get(key);
    if (!callback) {
      callback = (save) => {
        savesRef.current.set(key, save);
      };
      callbacksRef.current.set(key, callback);
    }
    return callback;
  }, []);

  const flush = useCallback(async () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    await Promise.all(savesRef.current.values());
  }, []);

  return useMemo(() => ({ register, flush }), [register, flush]);
}
