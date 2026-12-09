"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { App } from "antd";
import { useIntl } from "react-intl";
import { connectModalStackUrl } from "../url/controller";

export function ModalStackUrlController() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { modal } = App.useApp();
  const intl = useIntl();
  const confirmRef = useRef<() => Promise<boolean>>(async () => false);
  const connection = useRef<ReturnType<typeof connectModalStackUrl> | null>(null);
  confirmRef.current = async () =>
    Boolean(
      await modal.confirm({
        icon: null,
        title: intl.formatMessage({ id: "admin.core.modal.unsavedChanges" }),
        content: intl.formatMessage({ id: "admin.core.modal.unsavedChangesMessage" }),
        okText: intl.formatMessage({ id: "admin.core.modal.leave" }),
        cancelText: intl.formatMessage({ id: "admin.core.modal.stay" }),
      }),
    );

  useEffect(() => {
    const controller = connectModalStackUrl({
      read: () => new URL(window.location.href),
      replace: (url) => window.history.replaceState(window.history.state, "", url),
      confirmLeave: () => confirmRef.current(),
    });
    connection.current = controller;
    const onPopState = () => {
      void controller.syncLocation();
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      connection.current = null;
      window.removeEventListener("popstate", onPopState);
      controller.dispose();
    };
  }, []);

  useEffect(() => {
    void connection.current?.syncLocation();
  }, [pathname, searchParams]);
  return null;
}
