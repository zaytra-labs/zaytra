"use client";

import { decodeGlobalIdByType } from "@zaytra/graphql-global-id/codec";
import { GlobalIdEntity } from "@zaytra/graphql-global-id/core";
import { useProject } from "@/domains/workspace/hooks/use-project";
import { useWorkspace } from "@/domains/workspace/hooks/use-workspace";
import { useSession } from "@/domains/auth";
import { toast } from "sonner";
import { useApolloClient } from "@apollo/client/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { LuBlocks } from "react-icons/lu";
import type {
  AdminExtensionDescriptor,
  AdminPageLayoutProps,
  AdminSdk,
  AdminUiApi,
} from "zaytra/admin";
import { usePathParams } from "@/registry/path-params-context";
import type { SidebarItem } from "@/registry/registry";
import { SIDEBAR_ROOT_KEY, useDynamicSidebarStore } from "./dynamic-sidebar-store";
import { ExtensionDataGrid } from "./host/ui/data-grid";
import { ExtensionLoadingContent } from "./host/ui/loading-content";
import { ExtensionModalLayout } from "./host/ui/modal-layout";
import { ExtensionPageLayout } from "./host/ui/page-layout";
import { createExtensionSdk } from "./host/create-sdk";
import {
  createExtensionModalApi,
  registerExtensionModals,
  unregisterExtensionModals,
} from "./host/modal-api";
import { ExtensionIcon } from "./extension-icon";
import { ExtensionScope } from "./extension-scope";
import { createExtensionPath, extensionRouteSegment } from "./extension-route";
import { ExtensionsSync } from "./extensions-sync";
import { extensionRegistry, type ActiveExtension } from "./registry/extension-registry";
import { slotRegistry } from "./registry/slot-registry";
import { useIntl } from "react-intl";

/** Sidebar group for App pages without their own navigation. */
const APPS_SIDEBAR_KEY = "admin-apps";

function createUi(descriptor: AdminExtensionDescriptor): AdminUiApi {
  function Page(props: AdminPageLayoutProps) {
    const identityPage = props.title === undefined;
    return (
      <ExtensionPageLayout
        {...props}
        description={props.description ?? (identityPage ? descriptor.description : undefined)}
        icon={
          props.icon ??
          (identityPage && descriptor.icon ? (
            <ExtensionIcon decorative icon={descriptor.icon} size={28} />
          ) : undefined)
        }
        title={props.title ?? descriptor.displayName}
      />
    );
  }

  return {
    Page,
    ModalLayout: ExtensionModalLayout,
    LoadingContent: ExtensionLoadingContent,
    DataGrid: ExtensionDataGrid,
  };
}

function ownerFor(descriptor: AdminExtensionDescriptor): string {
  return `${descriptor.key}@${descriptor.version}:${descriptor.installationId ?? descriptor.remote.contentHash}`;
}

function descriptorSignature(descriptor: AdminExtensionDescriptor): string {
  return JSON.stringify(descriptor);
}

/** "billing-tools" → "Billing tools": the name of its own sidebar group. */
function domainLabel(domain: string): string {
  const words = domain.split("-").join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Sidebar path template of an extension page: `resolvePath` substitutes the parameters. */
function pagePattern(descriptor: AdminExtensionDescriptor, path = ""): string {
  const suffix = path.split("/").filter(Boolean).map(encodeURIComponent).join("/");
  const base = `/:orgName/:projectName/${extensionRouteSegment(descriptor)}`;
  return suffix ? `${base}/${suffix}` : base;
}

/** Sidebar items: explicit module navigation, plus one item per page that has none. */
export function sidebarContributions(active: readonly Pick<ActiveExtension, "descriptor">[]) {
  const byParent = new Map<string, SidebarItem[]>();
  const add = (parent: string, item: SidebarItem) =>
    byParent.set(parent, [...(byParent.get(parent) ?? []), item]);
  const customDomains = new Set<string>();

  for (const { descriptor } of active) {
    if (!descriptor.page) {
      continue;
    }
    const icon = descriptor.icon ? (
      <ExtensionIcon decorative icon={descriptor.icon} size={18} />
    ) : undefined;
    if (descriptor.navigation.length === 0) {
      add(descriptor.owner.kind === "app" ? APPS_SIDEBAR_KEY : "system", {
        key: `extension:${descriptor.key}`,
        label: descriptor.displayName,
        iconKey: descriptor.icon?.url,
        icon,
        path: pagePattern(descriptor),
        activePaths: [`${pagePattern(descriptor)}{/*path}`],
      });
      continue;
    }
    for (const item of descriptor.navigation) {
      const parent = item.domain === "system" ? "system" : `extension-domain:${item.domain}`;
      if (item.domain !== "system") {
        customDomains.add(item.domain);
      }
      add(parent, {
        key: `extension:${descriptor.key}:${item.id}`,
        label: item.label,
        iconKey: descriptor.icon?.url,
        icon,
        order: item.order,
        path: pagePattern(descriptor, item.path),
        activePaths: [],
      });
    }
  }

  // Items without an explicit order come after shell pages, sorted by name.
  const sorted = (items: SidebarItem[]) =>
    items
      .toSorted(
        (left, right) =>
          (left.order ?? 100) - (right.order ?? 100) || left.label.localeCompare(right.label),
      )
      .map((item, index) => ({ ...item, order: item.order ?? 100 + index }));

  return {
    apps: sorted(byParent.get(APPS_SIDEBAR_KEY) ?? []),
    system: sorted(byParent.get("system") ?? []),
    domains: [...customDomains].sort().map((domain): SidebarItem => ({
      key: `extension-domain:${domain}`,
      label: domainLabel(domain),
      type: "group",
      order: 100,
      children: sorted(byParent.get(`extension-domain:${domain}`) ?? []),
    })),
  };
}

/**
 * Activates the current project's extensions: SDK, modals, slots and sidebar items. Descriptors
 * come from `adminExtensions` (`ExtensionsSync`).
 */
export function ExtensionsHostProvider({ children }: { children: ReactNode }) {
  const adminIntl = useIntl();
  const { user } = useSession();
  const organizationId = useWorkspace().organization?.id;
  const project = useProject();
  const projectId = project && decodeGlobalIdByType(project.id, GlobalIdEntity.Project);
  const selection = JSON.stringify([user?.id, organizationId, projectId]);
  const activeSelection = useRef<string | null>(null);
  const router = useRouter();
  const client = useApolloClient();
  const path = usePathParams();
  const setSidebarChildren = useDynamicSidebarStore((state) => state.setChildren);
  const clearSidebarChildren = useDynamicSidebarStore((state) => state.clearChildren);
  const activeRef = useRef<ActiveExtension[]>([]);
  const disposeActive = useCallback(() => {
    activeRef.current.forEach(({ scope }) => {
      unregisterExtensionModals(scope.owner);
      scope.dispose();
    });
    activeRef.current = [];
    extensionRegistry.reset();
    slotRegistry.replace([]);
  }, []);

  const activateDescriptors = useCallback(
    (descriptors: readonly AdminExtensionDescriptor[]) => {
      const orgName = path.getParam("orgName") ?? "";
      const projectName = path.getParam("projectName") ?? "";
      const previousByKey = new Map(activeRef.current.map((item) => [item.descriptor.key, item]));

      const active = descriptors.map((descriptor): ActiveExtension => {
        const previous = previousByKey.get(descriptor.key);
        const canReuse =
          previous &&
          activeSelection.current === selection &&
          previous.sdk.context.scope === "project" &&
          previous.sdk.context.orgName === orgName &&
          previous.sdk.context.projectName === projectName &&
          descriptorSignature(previous.descriptor) === descriptorSignature(descriptor);

        if (canReuse) {
          previousByKey.delete(descriptor.key);
          return previous;
        }

        if (previous) {
          unregisterExtensionModals(previous.scope.owner);
          previous.scope.dispose();
          previousByKey.delete(descriptor.key);
        }

        const owner = ownerFor(descriptor);
        const scope = new ExtensionScope(owner);
        const projectPrefix = `/${encodeURIComponent(orgName)}/${encodeURIComponent(projectName)}`;
        const pagePath = (pathInPage: string) =>
          createExtensionPath({ orgName, projectName, descriptor, path: pathInPage });

        const sdk: AdminSdk = createExtensionSdk({
          extension: {
            key: descriptor.key,
            kind: descriptor.owner.kind,
            code: descriptor.owner.code,
            module: descriptor.module,
            version: descriptor.version,
            installationId: descriptor.installationId,
            displayName: descriptor.displayName,
            description: descriptor.description,
            icon: descriptor.icon,
          },
          context: {
            scope: "project",
            orgName,
            projectName,
            grantedScopes: descriptor.grantedScopes,
          },
          scope,
          projectTarget: organizationId && projectId ? { organizationId, projectId } : undefined,
          modals: createExtensionModalApi(descriptor, owner),
          navigation: {
            openPath: (pathInPage) => router.push(pagePath(pathInPage)),
            replacePath: (pathInPage) => router.replace(pagePath(pathInPage)),
            openCorePath: (corePath) => {
              if (
                !corePath.startsWith("/") ||
                corePath.startsWith("//") ||
                /^[a-z]+:/i.test(corePath)
              ) {
                throw new Error(`Core Admin path "${corePath}" is not allowed`);
              }
              router.push(`${projectPrefix}${corePath}`);
            },
          },
          graphql: {
            query: async (document, variables, options) => {
              const result = await client.query({
                query: document,
                variables: variables as Record<string, unknown>,
                fetchPolicy: options?.fresh ? "no-cache" : "network-only",
                ...(options?.fresh ? { context: { queryDeduplication: false } } : {}),
              });
              return result.data;
            },
            mutate: async (document, variables) => {
              const result = await client.mutate({
                mutation: document,
                variables: variables as Record<string, unknown>,
              });
              if (!result.data) {
                throw new Error("Admin extension GraphQL mutation returned no data");
              }
              return result.data;
            },
          },
          notifications: {
            success: (message, description) => void toast.success(message, { description }),
            error: (message, description) => void toast.error(message, { description }),
            info: (message, description) => void toast.info(message, { description }),
            warning: (message, description) => void toast.warning(message, { description }),
          },
          ui: createUi(descriptor),
        });

        registerExtensionModals(descriptor, owner, () => sdk);
        return { descriptor, scope, sdk };
      });

      previousByKey.forEach(({ scope }) => {
        unregisterExtensionModals(scope.owner);
        scope.dispose();
      });

      activeSelection.current = selection;
      activeRef.current = active;
      extensionRegistry.replace(active);
      slotRegistry.replace(
        active.flatMap(({ descriptor, scope }) =>
          descriptor.slots.map((slot) => ({
            owner: scope.owner,
            extensionKey: descriptor.key,
            descriptor: slot,
          })),
        ),
      );

      const sidebar = sidebarContributions(active);
      setSidebarChildren(APPS_SIDEBAR_KEY, sidebar.apps);
      setSidebarChildren("system", [
        ...(sidebar.apps.length > 0
          ? [
              {
                key: APPS_SIDEBAR_KEY,
                label: adminIntl.formatMessage({
                  id: "admin.navigation.apps.runtime.adminAppsHostProvider.apps",
                }),
                icon: <LuBlocks />,
                // After the shell's own groups: Settings and Activity.
                order: 50,
              },
            ]
          : []),
        ...sidebar.system,
      ]);
      setSidebarChildren(SIDEBAR_ROOT_KEY, sidebar.domains);
    },
    [adminIntl, client, path, router, setSidebarChildren, organizationId, projectId, selection],
  );

  const resetExtensions = useCallback(() => {
    disposeActive();
    clearSidebarChildren(APPS_SIDEBAR_KEY);
    clearSidebarChildren("system");
    clearSidebarChildren(SIDEBAR_ROOT_KEY);
  }, [clearSidebarChildren, disposeActive]);

  useEffect(() => resetExtensions, [resetExtensions]);

  return (
    <>
      <ExtensionsSync onDescriptors={activateDescriptors} onReset={resetExtensions} />
      {children}
    </>
  );
}
