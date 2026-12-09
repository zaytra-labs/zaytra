"use client";

import { Button, Dropdown } from "antd";
import { useConfirm } from "zaytra/admin";
import { createStyles } from "antd-style";
import { LuEllipsis, LuLanguages } from "react-icons/lu";
import type { ApiProject, LocaleCode } from "@/graphql/types";
import { Section } from "zaytra/admin";
import { ItemTile } from "@/ui-kit/item-tile";
import { getLanguageTag } from "../utils";
import { useIntl, FormattedMessage } from "react-intl";

const useStyles = createStyles(({ token }) => ({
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
    padding: "3px 8px",
    color: token.colorTextSecondary,
    fontSize: 12,
    fontWeight: 600,
    lineHeight: "18px",
    background: token.colorBgLayout,
    borderRadius: 10,
  },
  rowActions: { display: "flex", alignItems: "center", gap: 4 },
  rowAction: { width: 32, height: 32, padding: 0, borderColor: "transparent" },
}));

interface ProjectLanguagesCardProps {
  project: ApiProject;
  loading: boolean;
  onAdd: () => void;
  onDelete: (code: LocaleCode) => Promise<void>;
  onSetDefault: (code: LocaleCode) => Promise<void>;
  onSetActive: (code: LocaleCode, isActive: boolean) => Promise<void>;
}

export const ProjectLanguagesCard = ({
  project,
  loading,
  onAdd,
  onDelete,
  onSetDefault,
  onSetActive,
}: ProjectLanguagesCardProps) => {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const confirm = useConfirm();

  return (
    <Section
      flush
      testId="project-languages-card"
      actions={
        <Dropdown
          menu={{
            items: [
              {
                key: "add",
                label: adminIntl.formatMessage({
                  id: "admin.system.generalSettings.projectLanguagesCard.addLanguage",
                }),
                onClick: onAdd,
              },
            ],
          }}
          placement="bottomRight"
          trigger={["click"]}
        >
          <Button
            size="small"
            aria-label={adminIntl.formatMessage({
              id: "admin.system.generalSettings.projectLanguagesCard.languageActions",
            })}
            className={styles.menuButton}
            icon={<LuEllipsis />}
          />
        </Dropdown>
      }
      title={adminIntl.formatMessage({
        id: "admin.system.generalSettings.projectLanguagesCard.languages",
      })}
    >
      <div className={styles.body}>
        {[...project.languageSettings]
          .sort(
            (a, b) =>
              Number(b.code === project.defaultLocale) - Number(a.code === project.defaultLocale),
          )
          .map((language) => {
            const isDefault = language.code === project.defaultLocale;
            return (
              <ItemTile
                description={getLanguageTag(language.code)}
                key={language.code}
                leading={<LuLanguages />}
                trailing={
                  <span className={styles.rowActions}>
                    {isDefault ? (
                      <span className={styles.status}>
                        <FormattedMessage id="admin.system.generalSettings.projectLanguagesCard.default" />
                      </span>
                    ) : !language.isActive ? (
                      <span className={styles.status}>
                        <FormattedMessage id="admin.system.generalSettings.projectLanguagesCard.inactive" />
                      </span>
                    ) : null}
                    <Dropdown
                      menu={{
                        items: [
                          {
                            key: "default",
                            label: adminIntl.formatMessage({
                              id: "admin.system.generalSettings.projectLanguagesCard.setAsDefault",
                            }),
                            disabled: isDefault || !language.isActive,
                            onClick: () => void onSetDefault(language.code),
                          },
                          {
                            key: "toggleActive",
                            label: adminIntl.formatMessage({
                              id: language.isActive
                                ? "admin.system.generalSettings.projectLanguagesCard.deactivate"
                                : "admin.system.generalSettings.projectLanguagesCard.activate",
                            }),
                            disabled: isDefault,
                            onClick: () => void onSetActive(language.code, !language.isActive),
                          },
                          {
                            key: "delete",
                            label: adminIntl.formatMessage({
                              id: "admin.system.generalSettings.projectLanguagesCard.deleteLanguage",
                            }),
                            danger: true,
                            disabled: isDefault,
                            onClick: () =>
                              void confirm({
                                kind: "destructive",
                                title: adminIntl.formatMessage(
                                  {
                                    id: "admin.system.generalSettings.projectLanguagesCard.deleteValue0",
                                  },
                                  { value0: language.name },
                                ),
                                content: adminIntl.formatMessage({
                                  id: "admin.system.generalSettings.projectLanguagesCard.translatedContentWillNoLongerBeAvailableI",
                                }),
                                okText: adminIntl.formatMessage({
                                  id: "admin.system.generalSettings.projectLanguagesCard.delete",
                                }),
                                onConfirm: () => onDelete(language.code),
                              }),
                          },
                        ],
                      }}
                      placement="bottomRight"
                      trigger={["click"]}
                    >
                      <Button
                        aria-label={adminIntl.formatMessage(
                          {
                            id: "admin.system.generalSettings.projectLanguagesCard.value0Actions",
                          },
                          { value0: language.name },
                        )}
                        className={styles.rowAction}
                        disabled={loading}
                        icon={<LuEllipsis />}
                        type="text"
                      />
                    </Dropdown>
                  </span>
                }
                title={language.name}
              />
            );
          })}
      </div>
    </Section>
  );
};
