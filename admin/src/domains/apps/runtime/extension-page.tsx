"use client";

import { Skeleton } from "antd";
import { useRouter } from "next/navigation";
import { Suspense, use, useEffect, useSyncExternalStore } from "react";
import { AdminSdkProvider, ErrorState, InfoNote, type AdminPageComponent } from "zaytra/admin";
import type { ModulePageProps } from "@/registry";
import { ExtensionLoadingContent } from "./host/ui/loading-content";
import { ExtensionPageLayout } from "./host/ui/page-layout";
import { createExtensionPath, extensionKeyFromRoute } from "./extension-route";
import { ExtensionBoundary } from "./extension-boundary";
import { loadExtensionModule } from "./federation/load-remote-module";
import { extensionRegistry, type ActiveExtension } from "./registry/extension-registry";
import { useIntl, FormattedMessage } from "react-intl";

function PageLoader({ active }: { active?: ActiveExtension }) {
  if (active) {
    return (
      <active.sdk.ui.Page>
        <ExtensionLoadingContent />
      </active.sdk.ui.Page>
    );
  }

  return (
    <ExtensionPageLayout
      description={<Skeleton.Input active size="small" style={{ width: 280 }} />}
      title={<Skeleton.Input active size="small" style={{ width: 160 }} />}
    >
      <ExtensionLoadingContent />
    </ExtensionPageLayout>
  );
}

function RemotePageMount({
  active,
  path,
  searchParams,
}: {
  active: ActiveExtension;
  path: string;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const page = active.descriptor.page;
  if (!page) {
    return null;
  }
  const loaded = use(loadExtensionModule(active.descriptor, page.module));
  const Component = loaded.default as AdminPageComponent;

  return (
    <AdminSdkProvider sdk={active.sdk}>
      <Component
        sdk={active.sdk}
        route={{
          path,
          searchParams: Object.fromEntries(
            Object.entries(searchParams).filter(
              (entry): entry is [string, string | string[]] => entry[1] !== undefined,
            ),
          ),
        }}
      />
    </AdminSdkProvider>
  );
}

function routePath(value: ModulePageProps["pathParams"][string]): string {
  return Array.isArray(value) ? value.join("/") : typeof value === "string" ? value : "";
}

/**
 * Extension page: `/:orgName/:projectName/apps/:appCode/*` for an App and
 * `/:orgName/:projectName/modules/:module/*` for a service module.
 */
export default function ExtensionPage({ pathParams, searchParams = {} }: ModulePageProps) {
  const adminIntl = useIntl();
  const router = useRouter();
  const registryRevision = useSyncExternalStore(
    extensionRegistry.subscribe.bind(extensionRegistry),
    extensionRegistry.getSnapshot,
    extensionRegistry.getSnapshot,
  );
  const isApp = typeof pathParams.appCode === "string";
  const code = routePath(isApp ? pathParams.appCode : pathParams.module);
  const key = extensionKeyFromRoute(isApp ? "app" : "service", code);
  const active = extensionRegistry.get(key);
  const path = routePath(pathParams.path);
  const defaultPath = active?.descriptor.page?.defaultPath?.split("/").filter(Boolean).join("/");
  const shouldOpenDefaultPath = Boolean(active && !path && defaultPath);

  useEffect(() => {
    if (!active || !shouldOpenDefaultPath || !defaultPath) {
      return;
    }
    router.replace(
      createExtensionPath({
        orgName: routePath(pathParams.orgName),
        projectName: routePath(pathParams.projectName),
        descriptor: active.descriptor,
        path: defaultPath,
      }),
    );
  }, [
    active,
    defaultPath,
    pathParams.orgName,
    pathParams.projectName,
    router,
    shouldOpenDefaultPath,
  ]);

  if (!active) {
    if (registryRevision === 0) {
      return <PageLoader />;
    }

    return (
      <ErrorState
        testId="app-not-active"
        title={<FormattedMessage id="admin.apps.runtime.appRuntimePage.appIsNotActive" />}
        description={adminIntl.formatMessage(
          {
            id: "admin.apps.runtime.appRuntimePage.noActiveAdminUiDescriptorIsAvailableForV",
          },
          { value0: code },
        )}
      />
    );
  }

  if (!active.descriptor.page) {
    return (
      <InfoNote>
        {adminIntl.formatMessage(
          { id: "admin.apps.runtime.appRuntimePage.value0HasNoAdminPage" },
          { value0: active.descriptor.displayName },
        )}
      </InfoNote>
    );
  }

  if (shouldOpenDefaultPath) {
    return <PageLoader active={active} />;
  }

  return (
    <ExtensionBoundary extensionKey={key}>
      <Suspense fallback={<PageLoader active={active} />}>
        <RemotePageMount active={active} path={path} searchParams={searchParams} />
      </Suspense>
    </ExtensionBoundary>
  );
}
