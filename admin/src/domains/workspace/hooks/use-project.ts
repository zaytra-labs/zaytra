"use client";

import { useFragment } from "@apollo/client/react";
import type { ApiProject } from "@/graphql/types";
import { usePathParams } from "@/registry";
import { CURRENT_PROJECT_FRAGMENT } from "../graphql";

type ProjectContext = Pick<
  ApiProject,
  | "id"
  | "name"
  | "displayName"
  | "status"
  | "timezone"
  | "email"
  | "locales"
  | "defaultLocale"
  | "createdAt"
  | "updatedAt"
> & { brand: Pick<ApiProject["brand"], "squareLogo"> };

export function useProject(): ProjectContext | null {
  const pathParams = usePathParams();
  const projectName = pathParams.getParam("projectName");

  const projectFragment = useFragment<ProjectContext>({
    fragment: CURRENT_PROJECT_FRAGMENT,
    fragmentName: "CurrentProjectFields",
    from: projectName ? { __typename: "Project", name: projectName } : null,
  });

  return projectFragment.complete ? projectFragment.data : null;
}
