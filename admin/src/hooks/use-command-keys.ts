"use client";
import { useState } from "react";

export function createCommandKeys() {
  const keys = new Map<string, string>();
  return (intent: unknown) => {
    const id = JSON.stringify(intent);
    const commandKey = keys.get(id) ?? crypto.randomUUID();
    keys.set(id, commandKey);
    return {
      commandKey,
      settle: () => {
        if (keys.get(id) === commandKey) {
          keys.delete(id);
        }
      },
    };
  };
}

/** Retain one key per unresolved intent while this screen is mounted. */
export function useCommandKeys() {
  const [keyFor] = useState(createCommandKeys);
  return keyFor;
}

// A lost deletion response can outlive the selected workspace. Bind the key
// to this tab, account and intent, and never persist the authorization grant.
export function useDeletionKey(subject?: string) {
  const local = useCommandKeys();
  return (intent: unknown) => {
    const id = "deletion:" + JSON.stringify([subject, intent]);
    const fallback = local(id);
    let commandKey = fallback.commandKey;
    try {
      if (subject) {
        commandKey = sessionStorage.getItem(id) ?? commandKey;
        sessionStorage.setItem(id, commandKey);
      }
    } catch {
      /* Storage is optional. */
    }
    return {
      commandKey,
      settle() {
        fallback.settle();
        try {
          if (subject && sessionStorage.getItem(id) === commandKey) {
            sessionStorage.removeItem(id);
          }
        } catch {
          /* Storage is optional. */
        }
      },
    };
  };
}
