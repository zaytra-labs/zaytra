"use client";

import { useRouter } from "next/navigation";
import { Suspense, use, useEffect, useMemo, useSyncExternalStore } from "react";
import {
  AdminSdkProvider,
  ErrorState,
  InfoNote,
  type AdminPageComponent,
  Skeleton,
} from "zaytra/admin";
import { useAppsManagement } from "@/domains/apps/management/hooks";
import type { ModulePageProps } from "@/registry";
import { ExtensionLoadingContent } from "./host/ui/loading-content";
import { ExtensionPageLayout } from "./host/ui/page-layout";
import { createExtensionPath, extensionKeyFromRoute } from "./extension-route";
import { ExtensionBoundary } from "./extension-boundary";
import { loadExtensionModule } from "./federation/load-remote-module";
import { extensionRegistry, type ActiveExtension } from "./registry/extension-registry";
import { useIntl, FormattedMessage } from "react-intl";

const styles = {
  // These states stand on the page without a page layout.
  state: "m-4 w-auto",
};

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
      description={<Skeleton className="h-6 w-40" style={{ width: 280 }} />}
      title={<Skeleton className="h-6 w-40" style={{ width: 160 }} />}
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

function InactiveExtension({ code }: { code: string }) {
  const { formatMessage } = useIntl();
  return (
    <ErrorState
      className={styles.state}
      testId="app-not-active"
      title={<FormattedMessage id="admin.apps.runtime.appRuntimePage.appIsNotActive" />}
      description={formatMessage(
        { id: "admin.apps.runtime.appRuntimePage.noActiveAdminUiDescriptorIsAvailableForV" },
        { value0: code },
      )}
    />
  );
}

/** An App that is still being installed or resumed gets its page as soon as it is ready. */
function InactiveApp({ code }: { code: string }) {
  const where = useMemo(() => ({ code: { _eq: code } }), [code]);
  const { apps, loading, pending } = useAppsManagement(where);
  return pending || (loading && !apps.length) ? <PageLoader /> : <InactiveExtension code={code} />;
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

    return isApp ? <InactiveApp code={code} /> : <InactiveExtension code={code} />;
  }

  if (!active.descriptor.page) {
    return (
      <InfoNote className={styles.state}>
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
