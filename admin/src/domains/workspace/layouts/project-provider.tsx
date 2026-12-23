/**
 * @e2eScope Access
 * @e2e UI-acdn — Close a foreign organization and leave an unknown project
 * @e2e UI-achd — Close a project while an operator holds it
 * @e2e UI-acnf — Leave the not-found page and reload a project that did not load
 * @e2e UI-acpc — Keep a user without an organization on the own pages
 */
"use client";

import { LuLock } from "react-icons/lu";
import { FormattedMessage } from "react-intl";
import { Button, ErrorState } from "zaytra/admin";
import { FullscreenSpinner } from "@/ui-kit/fullscreen-spinner";
import type { ReactNode } from "react";
import { FullPageState } from "@/shared/components/full-page-state";
import { useOrganization, useCurrentProject } from "@/domains/workspace";
import { usePathParams } from "@/registry";

interface ProjectProviderProps {
  children: ReactNode;
}

export function ProjectProvider({ children }: ProjectProviderProps) {
  const pathContext = usePathParams();
  const orgName = pathContext.getParam("orgName");
  const projectName = pathContext.getParam("projectName");

  // CurrentProject has no variables. A new route needs a fresh read before any consumer mounts.
  if (!orgName || !projectName) {
    return children;
  }
  return (
    <ProjectSelection key={orgName + "/" + projectName} orgName={orgName} projectName={projectName}>
      {children}
    </ProjectSelection>
  );
}

function ProjectSelection({
  orgName,
  projectName,
  children,
}: ProjectProviderProps & { orgName: string; projectName: string }) {
  const { organization, loading, error, refetch } = useOrganization(orgName);
  const selected = organization?.name === orgName && !!organization.id;
  const {
    project,
    loading: projectLoading,
    error: projectError,
    refetch: refetchProject,
  } = useCurrentProject({
    skip: !selected,
    fetchPolicy: "network-only",
  });

  if ((loading && !selected) || (selected && projectLoading && project?.name !== projectName)) {
    return <FullscreenSpinner />;
  }
  const failure = error ?? projectError;
  if (failure) {
    return (
      <main className="p-6">
        <ErrorState
          description={failure.message}
          onRetry={() => void (error ? refetch() : refetchProject())}
        />
      </main>
    );
  }
  // IAM answers with no organization or project when the user has no access to it.
  if (!selected || project?.name !== projectName) {
    return (
      <FullPageState
        icon={<LuLock className="size-14" />}
        title={<FormattedMessage id="admin.core.accessDenied.title" />}
        description={<FormattedMessage id="admin.core.accessDenied.description" />}
        action={
          <Button asChild variant="outline">
            <a href="/workspace">
              <FormattedMessage id="admin.auth.session.workspace" />
            </a>
          </Button>
        }
      />
    );
  }
  return children;
}
