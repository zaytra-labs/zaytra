"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useOrganization, useCurrentProject } from "@/domains/workspace";
import { usePathParams } from "@/registry";

interface ProjectProviderProps {
  children: ReactNode;
}

export function ProjectProvider({ children }: ProjectProviderProps) {
  const pathContext = usePathParams();
  const orgName = pathContext.getParam("orgName");
  const projectName = pathContext.getParam("projectName");

  const { organization } = useOrganization(orgName ?? "", {
    skip: !orgName,
  });

  const skip = !organization?.id || !projectName;
  const { refetch } = useCurrentProject({ skip });
  const previousProjectName = useRef(projectName);

  useEffect(() => {
    if (!skip && previousProjectName.current !== projectName) {
      previousProjectName.current = projectName;
      void refetch().catch(() => undefined);
    }
  }, [skip, projectName, refetch]);

  return children;
}
