"use client";
import "@/domains/billing/extension-modules";
import { useMemo, type ReactNode } from "react";
import { useApolloClient, useQuery } from "@apollo/client/react";
import {
  ADMIN_EXTENSIONS_QUERY,
  toDescriptor,
  type AdminExtensionsQueryData,
} from "./extensions-sync";
import { scopedDescriptors } from "./descriptors";
import { OrganizationSlots, type ServiceGraphql } from "./service-slots";

export function WorkspaceExtensions({
  organizationId,
  orgName,
  label,
  children,
}: {
  organizationId: string;
  orgName: string;
  /** Name of the tab with `children`, shown when services add tabs next to it */
  label?: ReactNode;
  /** Content of the organization page itself */
  children?: ReactNode;
}) {
  const client = useApolloClient();
  const { data } = useQuery<AdminExtensionsQueryData>(ADMIN_EXTENSIONS_QUERY, {
    fetchPolicy: "no-cache",
  });
  const descriptors = useMemo(
    () => scopedDescriptors(data?.adminExtensions.map(toDescriptor) ?? [], "organization"),
    [data],
  );
  const context = useMemo(
    () => ({
      scope: "organization" as const,
      orgName,
      organizationId,
      grantedScopes: [],
    }),
    [organizationId, orgName],
  );
  const graphql = useMemo<ServiceGraphql>(
    () => ({
      query: async (query, variables, options) =>
        (
          await client.query({
            query,
            ...(options?.fresh ? { context: { queryDeduplication: false } } : {}),
            variables: variables as Record<string, unknown>,
            fetchPolicy: "no-cache",
          })
        ).data,
      mutate: async (mutation, variables) => {
        const { data } = await client.mutate({
          mutation,
          variables: variables as Record<string, unknown>,
          fetchPolicy: "no-cache",
        });
        if (data == null) {
          throw Error("Missing mutation response");
        }
        return data;
      },
    }),
    [client],
  );
  return (
    <OrganizationSlots descriptors={descriptors} context={context} graphql={graphql} label={label}>
      {children}
    </OrganizationSlots>
  );
}
