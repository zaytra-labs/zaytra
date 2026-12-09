"use client";

import { Button, Dropdown, Tag } from "antd";
import { createStyles } from "antd-style";
import {
  LuBadge as BrandOutlined,
  LuEllipsis as EllipsisOutlined,
  LuMapPin as MapPinOutlined,
  LuFolderKanban as ProjectOutlined,
} from "react-icons/lu";
import type { ApiProject } from "@/graphql/types";
import { shopCountries } from "@/defs/localization";
import { Section } from "zaytra/admin";
import { ItemTile } from "@/ui-kit/item-tile";
import type { ProjectSettingsSection } from "../modals";
import { useIntl, FormattedMessage } from "react-intl";

const useStyles = createStyles(() => ({
  menuButton: {
    padding: 0,
  },
  body: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
    padding: "14px 16px",
  },
  status: {
    flex: "0 0 auto",
    margin: 0,
    paddingInline: 8,
    border: 0,
    borderRadius: 10,
    fontSize: 12,
    fontWeight: 600,
    lineHeight: "20px",
  },
}));

interface ProjectContactDetailsCardProps {
  project: ApiProject;
  onEdit: (section: ProjectSettingsSection) => void;
}

export const ProjectContactDetailsCard = ({ project, onEdit }: ProjectContactDetailsCardProps) => {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const details = project.contactDetails;
  const countryName =
    shopCountries.find(({ value }) => value === project.address?.countryCode)?.name ??
    project.address?.countryCode ??
    "Not configured";
  const phone = details.phoneNumbers[0] ?? "No phone number";

  const menuItems = [
    {
      key: "contact",
      label: adminIntl.formatMessage({
        id: "admin.system.generalSettings.projectContactDetailsCard.editProjectProfile",
      }),
      "data-testid": "project-settings-menu-contact",
      onClick: () => onEdit("contact"),
    },
    {
      key: "address",
      label: adminIntl.formatMessage({
        id: "admin.system.generalSettings.projectContactDetailsCard.editProjectAddress",
      }),
      "data-testid": "project-settings-menu-address",
      onClick: () => onEdit("address"),
    },
    {
      key: "brand",
      label: adminIntl.formatMessage({
        id: "admin.system.generalSettings.projectContactDetailsCard.editBrand",
      }),
      "data-testid": "project-settings-menu-brand",
      onClick: () => onEdit("brand"),
    },
  ];

  return (
    <Section
      flush
      testId="project-contact-details-card"
      actions={
        <Dropdown menu={{ items: menuItems }} placement="bottomRight" trigger={["click"]}>
          <Button
            size="small"
            aria-label={adminIntl.formatMessage({
              id: "admin.system.generalSettings.projectContactDetailsCard.projectContactDetailsActions",
            })}
            className={styles.menuButton}
            icon={<EllipsisOutlined />}
          />
        </Dropdown>
      }
      title={adminIntl.formatMessage({
        id: "admin.system.generalSettings.projectContactDetailsCard.projectContactDetails",
      })}
    >
      <div className={styles.body}>
        <ItemTile
          ariaLabel={adminIntl.formatMessage({
            id: "admin.system.generalSettings.projectContactDetailsCard.editProjectProfile",
          })}
          dataTestId="project-profile-settings-item"
          description={adminIntl.formatMessage(
            {
              id: "admin.system.generalSettings.projectContactDetailsCard.value0Value1",
            },
            { value0: details.email ?? "No email address", value1: phone },
          )}
          leading={<ProjectOutlined />}
          onClick={() => onEdit("contact")}
          trailing={
            <Tag
              variant="outlined"
              color={project.status === "ACTIVE" ? "green" : "default"}
              className={styles.status}
            >
              {project.status === "ACTIVE" ? (
                <FormattedMessage id="admin.system.generalSettings.projectContactDetailsCard.active" />
              ) : (
                <FormattedMessage id="admin.system.generalSettings.projectContactDetailsCard.inactive" />
              )}
            </Tag>
          }
          title={adminIntl.formatMessage(
            {
              id: "admin.system.generalSettings.projectContactDetailsCard.value0Value1",
            },
            { value0: details.name, value1: details.slug },
          )}
        />
        <ItemTile
          ariaLabel={adminIntl.formatMessage({
            id: "admin.system.generalSettings.projectContactDetailsCard.editProjectAddress",
          })}
          dataTestId="project-address-settings-item"
          description={countryName}
          leading={<MapPinOutlined />}
          onClick={() => onEdit("address")}
          title={adminIntl.formatMessage({
            id: "admin.system.generalSettings.projectContactDetailsCard.projectAddress",
          })}
        />
        <ItemTile
          ariaLabel={adminIntl.formatMessage({
            id: "admin.system.generalSettings.projectContactDetailsCard.editBrand",
          })}
          dataTestId="project-brand-settings-item"
          description={
            <FormattedMessage id="admin.system.generalSettings.projectContactDetailsCard.logosColorsCoverCopyAndSocialLinks" />
          }
          leading={<BrandOutlined />}
          onClick={() => onEdit("brand")}
          title={adminIntl.formatMessage({
            id: "admin.system.generalSettings.projectContactDetailsCard.brand",
          })}
        />
      </div>
    </Section>
  );
};
