"use client";

import { ModalFrame } from "@/layouts/modals";
import type { AdminModalLayoutProps } from "zaytra/admin";

/**
 * `sdk.ui.ModalLayout`: `ModalFrame` without submit (the module renders buttons in `actions`). `name` is set
 * explicitly: the extension modal type is dynamic (`<owner>:<modal>`), and e2e and modules rely on
 * the stable testid `admin-app-modal`.
 */
export function ExtensionModalLayout({ title, children, actions, size }: AdminModalLayoutProps) {
  return (
    <ModalFrame name="admin-app" title={title} size={size} headerExtra={actions} submit={null}>
      {children}
    </ModalFrame>
  );
}
