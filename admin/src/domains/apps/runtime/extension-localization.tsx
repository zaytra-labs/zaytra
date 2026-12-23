"use client";

import { createElement, type ComponentType } from "react";
import { ADMIN_LOCALES_MODULE } from "@zaytra/admin-contract/descriptor";
import type { AdminExtensionDescriptor } from "zaytra/admin";
import { hasScope, registerExtensionCatalog } from "@/localization/catalog-cache";
import { IntlScopeBoundary } from "@/localization/scope-boundary";
import { isLocalRemote } from "./descriptors";
import { getFederationRuntime } from "./federation/runtime";

type LocalesModule = { default: (locale: string) => Promise<Record<string, string>> };

/** Catalog scope of a module from its remote. */
function extensionCatalogScope(descriptor: AdminExtensionDescriptor): string | undefined {
  // A module built into the shell has no remote to load catalogs from; its catalogs ship with it.
  if (descriptor.locales.length === 0 || isLocalRemote(descriptor.remote)) {
    return undefined;
  }
  const scope = `extension:${descriptor.key}@${descriptor.remote.contentHash}`;
  if (!hasScope(scope)) {
    const locales = new Set(descriptor.locales);
    registerExtensionCatalog(scope, async (locale) => {
      if (!locales.has(locale)) {
        return {};
      }
      const runtime = await getFederationRuntime();
      const exposed = ADMIN_LOCALES_MODULE.replace(/^\.\//, "");
      const module = await runtime.loadRemote<LocalesModule>(
        `${descriptor.remote.name}/${exposed}`,
      );
      if (!module?.default) {
        throw new Error(`${descriptor.key} has no ${ADMIN_LOCALES_MODULE} module`);
      }
      return module.default(locale);
    });
  }
  return scope;
}

/**
 * Module component inside the extension's localization scope: platform catalogs for Apps, the
 * App catalog built into the shell (`app:<code>`), and the module's catalogs from its remote.
 */
export function withExtensionLocalization<T extends object>(
  descriptor: AdminExtensionDescriptor,
  Component: ComponentType<T>,
): ComponentType<T> {
  const builtIn = descriptor.owner.kind === "app" ? `app:${descriptor.owner.code}` : undefined;
  const remote = extensionCatalogScope(descriptor);
  const scopes = [
    "apps",
    ...(builtIn && hasScope(builtIn) ? ["media", builtIn] : []),
    ...(remote ? [remote] : []),
  ];
  function LocalizedExtension(props: T) {
    return <IntlScopeBoundary scopes={scopes}>{createElement(Component, props)}</IntlScopeBoundary>;
  }
  LocalizedExtension.displayName = `Localized(${descriptor.key})`;
  return LocalizedExtension;
}
