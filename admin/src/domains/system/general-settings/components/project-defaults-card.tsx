"use client";

import { Button, Dropdown } from "antd";
import { createStyles } from "antd-style";
import { LuClock3, LuEllipsis } from "react-icons/lu";
import type { ApiProject } from "@/graphql/types";
import { Section } from "zaytra/admin";
import { ItemTile } from "@/ui-kit/item-tile";
import { formatTimeZoneLabel } from "../utils";
import { useIntl } from "react-intl";

const useStyles = createStyles(() => ({
  menuButton: {
    padding: 0,
  },
  body: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: 12,
    "@media (max-width: 760px)": {
      gridTemplateColumns: "1fr",
    },
  },
}));

interface ProjectDefaultsCardProps {
  project: ApiProject;
  onEdit: () => void;
}

export const ProjectDefaultsCard = ({ project, onEdit }: ProjectDefaultsCardProps) => {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const defaults = project.defaults;
  const menuItems = [
    {
      key: "edit",
      label: adminIntl.formatMessage({
        id: "admin.system.generalSettings.projectDefaultsCard.editProjectDefaults",
      }),
      "data-testid": "project-defaults-menu-edit",
      onClick: onEdit,
    },
  ];
  const tiles = [
    {
      key: "time-zone",
      icon: <LuClock3 />,
      label: adminIntl.formatMessage({
        id: "admin.system.generalSettings.projectDefaultsCard.timeZone",
      }),
      value: formatTimeZoneLabel(defaults.timezone),
    },
  ];

  return (
    <Section
      bodyClassName={styles.body}
      testId="project-defaults-card"
      actions={
        <Dropdown menu={{ items: menuItems }} placement="bottomRight" trigger={["click"]}>
          <Button
            size="small"
            aria-label={adminIntl.formatMessage({
              id: "admin.system.generalSettings.projectDefaultsCard.projectDefaultsActions",
            })}
            className={styles.menuButton}
            icon={<LuEllipsis />}
          />
        </Dropdown>
      }
      title={adminIntl.formatMessage({
        id: "admin.system.generalSettings.projectDefaultsCard.projectDefaults",
      })}
    >
      {tiles.map((tile) => (
        <ItemTile
          ariaLabel={adminIntl.formatMessage(
            { id: "admin.system.generalSettings.projectDefaultsCard.editValue0" },
            { value0: tile.label },
          )}
          description={tile.value}
          key={tile.key}
          leading={tile.icon}
          onClick={onEdit}
          title={tile.label}
        />
      ))}
    </Section>
  );
};
