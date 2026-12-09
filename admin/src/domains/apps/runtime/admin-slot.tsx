"use client";

import { Suspense, use, useSyncExternalStore, type ReactNode } from "react";
import { Skeleton } from "antd";
import { ADMIN_SLOTS } from "@zaytra/admin-contract/descriptor";
import {
  AdminSdkProvider,
  ErrorState,
  type AdminSlotComponent,
  type AdminSlotContextMap,
  type AdminSlotName,
} from "zaytra/admin";
import { ExtensionBoundary } from "./extension-boundary";
import { loadExtensionModule } from "./federation/load-remote-module";
import { extensionRegistry, type ActiveExtension } from "./registry/extension-registry";
import { slotRegistry, type RegisteredSlotContribution } from "./registry/slot-registry";
import { useIntl, FormattedMessage } from "react-intl";

interface RemoteContributionProps<TSlot extends AdminSlotName> {
  active: ActiveExtension;
  module: string;
  context: AdminSlotContextMap[TSlot];
}

function RemoteContribution<TSlot extends AdminSlotName>({
  active,
  module,
  context,
}: RemoteContributionProps<TSlot>) {
  const loaded = use(loadExtensionModule(active.descriptor, module));
  const Component = loaded.default as AdminSlotComponent<TSlot>;

  return (
    <AdminSdkProvider sdk={active.sdk}>
      <Component sdk={active.sdk} context={context} />
    </AdminSdkProvider>
  );
}

/** A single slot contribution: an extension module with error and loading isolation. */
export function SlotContribution<TSlot extends AdminSlotName>({
  contribution,
  context,
  fallback,
}: {
  contribution: RegisteredSlotContribution;
  context: AdminSlotContextMap[TSlot];
  fallback?: ReactNode;
}) {
  const active = extensionRegistry.get(contribution.extensionKey);
  if (!active) {
    return fallback ?? null;
  }

  return (
    <ExtensionBoundary extensionKey={contribution.extensionKey} fallback={fallback}>
      <Suspense fallback={<Skeleton active paragraph={{ rows: 2 }} />}>
        <RemoteContribution
          active={active}
          module={contribution.descriptor.module}
          context={context}
        />
      </Suspense>
    </ExtensionBoundary>
  );
}

/**
 * Contributions of active extensions to a slot that are available under the installation scopes.
 * Re-renders when the set of extensions changes.
 */
export function useSlotContributions(
  slot: AdminSlotName,
  ownerProviderCode?: string,
): RegisteredSlotContribution[] {
  useSyncExternalStore(
    slotRegistry.subscribe.bind(slotRegistry),
    slotRegistry.getSnapshot,
    slotRegistry.getSnapshot,
  );
  return slotRegistry.forSlot(slot, ownerProviderCode).filter((contribution) => {
    const active = extensionRegistry.get(contribution.extensionKey);
    return contribution.descriptor.requiredScopes.every((scope) =>
      active?.sdk.context.grantedScopes.includes(scope),
    );
  });
}

type AdminSlotProps<TSlot extends AdminSlotName> = {
  slot: TSlot;
  context: AdminSlotContextMap[TSlot];
  fallback?: ReactNode;
  /** Provider code for slots with `provider: true`: the slot renders the single owner. */
  ownerProviderCode?: string;
};

/** Shell embedding point: all extension contributions to the slot, in order. */
export function AdminSlot<TSlot extends AdminSlotName>({
  slot,
  context,
  ownerProviderCode,
  fallback,
}: AdminSlotProps<TSlot>) {
  const adminIntl = useIntl();
  const contributions = useSlotContributions(slot, ownerProviderCode);

  if (ADMIN_SLOTS[slot].provider && ownerProviderCode && contributions.length > 1) {
    return (
      <>
        <ErrorState
          testId="app-slot-ownership-conflict"
          title={<FormattedMessage id="admin.apps.runtime.adminAppSlot.appSlotOwnershipConflict" />}
          description={adminIntl.formatMessage(
            {
              id: "admin.apps.runtime.adminAppSlot.moreThanOneAppClaimsProviderValue0ForSlo",
            },
            { value0: ownerProviderCode, value1: slot },
          )}
        />
        {fallback}
      </>
    );
  }

  if (contributions.length === 0) {
    return fallback ?? null;
  }

  return contributions.map((contribution) => (
    <SlotContribution
      key={`${contribution.owner}:${contribution.descriptor.id}`}
      contribution={contribution}
      context={context}
      fallback={fallback}
    />
  ));
}
