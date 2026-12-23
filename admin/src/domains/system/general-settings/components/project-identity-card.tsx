"use client";

import { useIntl } from "react-intl";
import { LuPencil } from "react-icons/lu";
import { Badge, Button, RecordFields, Section } from "zaytra/admin";
import type { ApiProject } from "@/graphql/types";

interface ProjectIdentityCardProps {
  project: Pick<ApiProject, "name" | "displayName" | "status">;
  onEdit: () => void;
}

export const ProjectIdentityCard = ({ project, onEdit }: ProjectIdentityCardProps) => {
  const intl = useIntl();
  const active = project.status === "ACTIVE";
  const label = (id: string) =>
    intl.formatMessage({ id: `admin.system.generalSettings.identity.${id}` });
  return (
    <Section
      variant="plain"
      testId="project-identity-card"
      title={label("title")}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={label("edit")}
          data-testid="project-identity-settings-item"
          onClick={onEdit}
        >
          <LuPencil aria-hidden />
          {label("editAction")}
        </Button>
      }
    >
      <RecordFields
        items={[
          { label: label("name"), value: project.displayName },
          { label: label("handle"), value: <span className="font-mono">{project.name}</span> },
          {
            label: label("status"),
            value: (
              <Badge variant={active ? "success" : "muted"}>
                {label(active ? "active" : "inactive")}
              </Badge>
            ),
          },
        ]}
      />
    </Section>
  );
};
