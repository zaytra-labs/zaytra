"use client";

import { useQuery } from "@apollo/client/react";
import type { ApiOrganization } from "@/graphql/types";
import { usePathParams } from "@/registry";
import { ORGANIZATION_QUERY } from "../graphql";

export interface WorkspaceValue {
  organization: ApiOrganization | null;
}

export function useWorkspace(): WorkspaceValue {
  const pathParams = usePathParams();
  const organizationName = pathParams.getParam("orgName");

  const { data } = useQuery<{ organization: ApiOrganization | null }>(ORGANIZATION_QUERY, {
    variables: { name: organizationName },
    skip: !organizationName,
    fetchPolicy: "cache-only",
  });
  return {
    organization:
      organizationName && data?.organization?.name === organizationName ? data.organization : null,
  };
}
