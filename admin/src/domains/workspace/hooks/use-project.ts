"use client";

import { gql } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import type { ApiProject } from "@/graphql/types";
import { usePathParams } from "@/registry";
import { CURRENT_PROJECT_FRAGMENT } from "../graphql";

type ProjectContext = Pick<
  ApiProject,
  "id" | "name" | "displayName" | "status" | "createdAt" | "updatedAt"
>;

const PROJECT_CONTEXT_QUERY = gql`
  query ProjectContext {
    currentProject {
      ...CurrentProjectFields
    }
  }
  ${CURRENT_PROJECT_FRAGMENT}
`;

export function useProject(): ProjectContext | null {
  const pathParams = usePathParams();
  const projectName = pathParams.getParam("projectName");

  const { data } = useQuery<{ currentProject: ProjectContext | null }>(PROJECT_CONTEXT_QUERY, {
    skip: !projectName,
    fetchPolicy: "cache-only",
  });
  return projectName && data?.currentProject?.name === projectName ? data.currentProject : null;
}
