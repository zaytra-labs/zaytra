"use client";

import "@/domains/billing/extension-modules";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useApolloClient, useQuery } from "@apollo/client/react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "zaytra/admin";
import type {
  AdminExtensionDescriptor,
  AdminOperatorContext,
  AdminOperatorOrganizationContext,
  AdminSlotName,
} from "zaytra/admin";
import { isLocalRemote, scopedDescriptors } from "@/domains/apps/runtime/descriptors";
import {
  placements,
  ServiceSlot,
  type Placement,
  type ServiceGraphql,
} from "@/domains/apps/runtime/service-slots";
import type { OpsOperatorExtension } from "@/graphql/ops-types";
import { OPERATOR_EXTENSIONS_QUERY, type OperatorExtensionsQueryData } from "../graphql";
import { useOperatorSession } from "../session/operator-session";

/** Operator extensions arrive already filtered by the operator's capabilities. */
export function toOperatorDescriptor(node: OpsOperatorExtension): AdminExtensionDescriptor {
  return {
    scope: "operator",
    key: node.key,
    owner: { kind: "service", code: node.service },
    module: node.module,
    installationId: null,
    displayName: node.displayName,
    description: node.description,
    icon: null,
    version: node.version,
    sdkVersionRange: node.sdkVersionRange,
    remote: node.remote,
    page: null,
    navigation: [],
    modals: [],
    slots: node.slots.map((slot) => ({
      id: slot.id,
      slot: slot.slot,
      module: slot.module,
      ...(slot.label === null || slot.label === undefined ? {} : { label: slot.label }),
      order: slot.order,
      requiredScopes: [],
      providerCodes: [],
    })),
    grantedScopes: [],
    locales: node.locales,
  };
}

interface OperatorExtensionsValue {
  descriptors: readonly AdminExtensionDescriptor[];
  loading: boolean;
  error: Error | null;
  refetch: () => Promise<unknown>;
  /** The SDK GraphQL of operator modules: the Ops API, scoped to one organization when given. */
  graphqlFor: (organizationId?: string) => ServiceGraphql;
}

const OperatorExtensionsContext = createContext<OperatorExtensionsValue>({
  descriptors: [],
  loading: false,
  error: null,
  refetch: async () => undefined,
  graphqlFor: () => {
    throw new Error("Operator extensions are not mounted");
  },
});

/** Loads the operator modules of services once per console session. */
export function OperatorExtensionsProvider({ children }: { children: ReactNode }) {
  const client = useApolloClient();
  const { data, loading, error, refetch } = useQuery<OperatorExtensionsQueryData>(
    OPERATOR_EXTENSIONS_QUERY,
    {
      fetchPolicy: "no-cache",
    },
  );
  const value = useMemo<OperatorExtensionsValue>(() => {
    const adapters = new Map<string, ServiceGraphql>();
    return {
      loading: loading && !data,
      error: error ?? null,
      refetch: () => refetch(),
      // The Ops host serves no extension modules, so only modules built into the shell can mount.
      descriptors: scopedDescriptors(
        (data?.operatorExtensions ?? [])
          .filter((node) => isLocalRemote(node.remote))
          .map(toOperatorDescriptor),
        "operator",
      ),
      graphqlFor: (organizationId) => {
        const key = organizationId ?? "";
        let adapter = adapters.get(key);
        if (!adapter) {
          const context = organizationId ? { opsOrganization: organizationId } : {};
          adapter = {
            query: async (query, variables) =>
              (
                await client.query({
                  query,
                  variables: variables as Record<string, unknown>,
                  context,
                  fetchPolicy: "no-cache",
                })
              ).data,
            mutate: async (mutation, variables) => {
              const { data: result } = await client.mutate({
                mutation,
                variables: variables as Record<string, unknown>,
                context,
                fetchPolicy: "no-cache",
              });
              if (result === null || result === undefined) {
                throw Error("Missing mutation response");
              }
              return result;
            },
          };
          adapters.set(key, adapter);
        }
        return adapter;
      },
    };
  }, [client, data, loading, error, refetch]);
  return (
    <OperatorExtensionsContext.Provider value={value}>
      {children}
    </OperatorExtensionsContext.Provider>
  );
}

export function useOperatorExtensions() {
  return useContext(OperatorExtensionsContext);
}

export function useOperatorPlacements(slot: AdminSlotName): Placement[] {
  const { descriptors } = useOperatorExtensions();
  return useMemo(() => placements(descriptors, slot), [descriptors, slot]);
}

function useOperatorContext(): AdminOperatorContext {
  const { operator } = useOperatorSession();
  const capabilities = operator?.capabilities;
  return useMemo(
    () => ({ scope: "operator", capabilities: capabilities ?? [], grantedScopes: [] }),
    [capabilities],
  );
}

/** An operator slot without an organization: a navigation page or an overview widget. */
export function OperatorSlot({ item }: { item: Placement }) {
  const { graphqlFor } = useOperatorExtensions();
  const context = useOperatorContext();
  return <ServiceSlot item={item} context={context} graphql={graphqlFor()} />;
}

/** `platform.organization.sections` and `platform.organization.tabs` of one organization. */
export function OperatorOrganizationSlots({ organizationId }: { organizationId: string }) {
  const { graphqlFor } = useOperatorExtensions();
  const base = useOperatorContext();
  const context = useMemo<AdminOperatorOrganizationContext>(
    () => ({ ...base, organizationId }),
    [base, organizationId],
  );
  const graphql = graphqlFor(organizationId);
  const sections = useOperatorPlacements("platform.organization.sections");
  const tabs = useOperatorPlacements("platform.organization.tabs");
  const render = (item: Placement) => (
    <ServiceSlot key={item.key} item={item} context={context} graphql={graphql} />
  );
  return (
    <>
      {sections.map(render)}
      {tabs.length === 1 && render(tabs[0])}
      {tabs.length > 1 && (
        <Tabs defaultValue={tabs[0]?.key}>
          <TabsList>
            {tabs.map((item) => (
              <TabsTrigger key={item.key} value={item.key}>
                {item.slot.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {tabs.map((item) => (
            <TabsContent key={item.key} value={item.key}>
              {render(item)}
            </TabsContent>
          ))}
        </Tabs>
      )}
    </>
  );
}

/** Path of the console page of a `platform.navigation` contribution. */
export function extensionPath(item: Placement) {
  return (
    "/extensions/" +
    encodeURIComponent(item.descriptor.key) +
    "/" +
    encodeURIComponent(item.slot.id)
  );
}
