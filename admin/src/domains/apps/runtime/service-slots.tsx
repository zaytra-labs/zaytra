"use client";
import { useEffect, useMemo, useState, Suspense, type ReactNode } from "react";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "zaytra/admin";
import type {
  AdminExtensionDescriptor,
  AdminExtensionSlot,
  AdminOperatorContext,
  AdminOrganizationContext,
  AdminSlotName,
} from "zaytra/admin";
import { RemoteContribution } from "./admin-slot";
import { ExtensionBoundary } from "./extension-boundary";
import { ExtensionScope } from "./extension-scope";
import { createExtensionSdk, type CreateExtensionSdkOptions } from "./host/create-sdk";
import { ExtensionDataGrid } from "./host/ui/data-grid";
import { ExtensionLoadingContent } from "./host/ui/loading-content";
import { ExtensionModalLayout } from "./host/ui/modal-layout";
import { ExtensionPageLayout } from "./host/ui/page-layout";

export type ServiceGraphql = CreateExtensionSdkOptions["graphql"];
export type Placement = {
  key: string;
  descriptor: AdminExtensionDescriptor;
  slot: AdminExtensionSlot;
};

export function placements(descriptors: readonly AdminExtensionDescriptor[], name: AdminSlotName) {
  return descriptors
    .flatMap((descriptor) =>
      descriptor.slots
        .filter((slot) => slot.slot === name)
        .map((slot) => ({ key: descriptor.key + "/" + slot.id, descriptor, slot })),
    )
    .sort((a, b) => a.slot.order - b.slot.order || a.key.localeCompare(b.key));
}

function unavailable(): never {
  throw Error("This operation requires a project extension");
}

/** Surfaces that mount service slots outside a project: a workspace page or the Ops console. */
export type ServiceSlotContext = AdminOrganizationContext | AdminOperatorContext;

/**
 * Lifetime belongs to the mounted surface. Never register an organization or an operator surface in
 * the project registry.
 */
export function ServiceSlot({
  item,
  context,
  graphql,
}: {
  item: Placement;
  context: ServiceSlotContext;
  graphql: ServiceGraphql;
}) {
  const { descriptor, slot } = item;
  const [mounted, activate] = useState<{
    active: import("./registry/extension-registry").ActiveExtension;
    context: ServiceSlotContext;
    graphql: ServiceGraphql;
  }>();
  useEffect(() => {
    const scope = new ExtensionScope(descriptor.key);
    const sdk = createExtensionSdk({
      scope,
      context,
      graphql,
      extension: {
        key: descriptor.key,
        ...descriptor.owner,
        module: descriptor.module,
        version: descriptor.version,
        installationId: null,
        displayName: descriptor.displayName,
        description: descriptor.description,
        icon: descriptor.icon,
      },
      modals: {
        open: unavailable,
        openCore: unavailable,
        closeCurrent: unavailable,
        setCurrentDirty: unavailable,
      },
      navigation: { openPath: unavailable, replacePath: unavailable, openCorePath: unavailable },
      notifications: {
        success: (message, description) => void toast.success(message, { description }),
        error: (message, description) => void toast.error(message, { description }),
        info: (message, description) => void toast.info(message, { description }),
        warning: (message, description) => void toast.warning(message, { description }),
      },
      ui: {
        Page: ExtensionPageLayout,
        ModalLayout: ExtensionModalLayout,
        LoadingContent: ExtensionLoadingContent,
        DataGrid: ExtensionDataGrid,
      },
    });
    activate({ active: { descriptor, scope, sdk }, context, graphql });
    return () => scope.dispose();
  }, [descriptor, context, graphql]);
  if (!mounted || mounted.context !== context || mounted.graphql !== graphql) {
    return null;
  }
  const { active } = mounted;
  if (
    active.descriptor !== descriptor ||
    !active.scope.isActive ||
    descriptor.scope !== context.scope
  ) {
    return null;
  }
  return (
    <ExtensionBoundary extensionKey={descriptor.key}>
      <Suspense fallback={null}>
        <RemoteContribution active={active} context={context} module={slot.module} />
      </Suspense>
    </ExtensionBoundary>
  );
}

const PAGE_TAB = "organization";

/** Parameters of the address when the page was opened, for example `?billing=success`. */
function openedWith() {
  return typeof window === "undefined"
    ? []
    : Array.from(new URLSearchParams(window.location.search).keys());
}

/**
 * The organization page and the tabs that services add to it. A parameter of the address named
 * after a service opens its tab: this is how a payment provider returns the user to billing.
 */
export function OrganizationSlots({
  descriptors,
  context,
  graphql,
  label,
  children,
}: {
  descriptors: readonly AdminExtensionDescriptor[];
  context: AdminOrganizationContext;
  graphql: ServiceGraphql;
  label?: ReactNode;
  children?: ReactNode;
}) {
  const [parameters] = useState(openedWith);
  const [selected, select] = useState<string>();
  const render = (item: Placement) => (
    <ServiceSlot key={item.key} item={item} context={context} graphql={graphql} />
  );
  const tabs = useMemo(() => placements(descriptors, "workspace.organization.tabs"), [descriptors]);
  const sections = placements(descriptors, "workspace.organization.sections").map(render);
  const list = tabs.map((item) => (
    <TabsTrigger key={item.key} value={item.key}>
      {item.slot.label}
    </TabsTrigger>
  ));
  const panels = tabs.map((item) => (
    <TabsContent key={item.key} value={item.key}>
      {render(item)}
    </TabsContent>
  ));
  if (!children) {
    return (
      <>
        {sections}
        {tabs.length > 0 && (
          <Tabs defaultValue={tabs[0]?.key}>
            <TabsList>{list}</TabsList>
            {panels}
          </Tabs>
        )}
      </>
    );
  }
  const requested = tabs.find((item) => parameters.includes(item.descriptor.owner.code))?.key;
  return (
    // The page stays in one panel while the tabs load, so its state and requests are kept.
    <Tabs className="gap-6" value={selected ?? requested ?? PAGE_TAB} onValueChange={select}>
      {tabs.length > 0 && (
        <TabsList>
          <TabsTrigger value={PAGE_TAB}>{label}</TabsTrigger>
          {list}
        </TabsList>
      )}
      <TabsContent value={PAGE_TAB} className="mt-0 flex flex-col gap-6">
        {children}
        {sections}
      </TabsContent>
      {panels}
    </Tabs>
  );
}
