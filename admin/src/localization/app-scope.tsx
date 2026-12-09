"use client";

import { createElement, type ComponentType } from "react";
import { hasScope } from "./catalog-cache";
import { IntlScopeBoundary } from "./scope-boundary";

export function withAppLocalization<T extends object>(
  appCode: string,
  Component: ComponentType<T>,
): ComponentType<T> {
  const scope = `app:${appCode}`;
  function LocalizedApp(props: T) {
    return (
      <IntlScopeBoundary scopes={hasScope(scope) ? ["apps", "media", scope] : ["apps"]}>
        {createElement(Component, props)}
      </IntlScopeBoundary>
    );
  }
  return LocalizedApp;
}
