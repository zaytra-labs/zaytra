"use client";
import { decodeGlobalIdByType } from "@zaytra/graphql-global-id/codec";
import { GlobalIdEntity } from "@zaytra/graphql-global-id/core";
import { useAuthorize } from "./use-authorize";
import { useCurrentProject } from "./use-current-project";
import { useWorkspace } from "./use-workspace";
export function useProjectAuthorization(resource: string, action: string) {
  const { project } = useCurrentProject();
  const { organization } = useWorkspace();
  const projectId = project?.id ? decodeGlobalIdByType(project.id, GlobalIdEntity.Project) : "";
  return useAuthorize(
    { organizationId: organization?.id ?? "", domain: `project:${projectId}`, resource, action },
    { skip: !organization || !project },
  );
}
