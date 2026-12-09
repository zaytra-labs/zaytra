"use client";

import { Tabs } from "antd";
import { createStyles } from "antd-style";
import { ErrorState } from "zaytra/admin";
import { AdminSlot, SlotContribution, useSlotContributions } from "@/domains/apps";
import { usePathParams } from "@/registry";
import type { LocaleCode } from "@/graphql/types";
import { DataLayout } from "@/layouts/data";
import { useToast } from "zaytra/admin";
import {
  ProjectContactDetailsCard,
  ProjectDefaultsCard,
  ProjectLanguagesCard,
  ProjectDangerZoneCard,
} from "../components";
import { useGeneralSettings, useLanguageSettingsMutations } from "../hooks";
import {
  type ProjectSettingsSection,
  useAddProjectLanguageModal,
  useEditProjectDefaultsModal,
  useEditProjectSettingsModal,
} from "../modals";
import { FormattedMessage, useIntl } from "react-intl";

const useStyles = createStyles(() => ({
  content: {
    width: "100%",
    maxWidth: 820,
    marginInline: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 16,
    paddingBottom: 16,
  },
  sections: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
}));

export default function GeneralSettingsPage() {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const toast = useToast();
  const { project, loading, error, refetch } = useGeneralSettings();
  const editProjectSettingsModal = useEditProjectSettingsModal();
  const editProjectDefaultsModal = useEditProjectDefaultsModal();
  const addProjectLanguageModal = useAddProjectLanguageModal();
  const languageMutations = useLanguageSettingsMutations();
  const extensionTabs = useSlotContributions("project.settings.tabs");
  const pathParams = usePathParams();

  const openEditor = (section: ProjectSettingsSection) => {
    if (!project) {
      return;
    }
    editProjectSettingsModal.push({ section, project, onSaved: refetch });
  };

  const openDefaultsEditor = () => {
    if (!project) {
      return;
    }
    editProjectDefaultsModal.push({ project, onSaved: refetch });
  };

  const openLanguageEditor = () => {
    if (!project) {
      return;
    }
    addProjectLanguageModal.push({ project, onSaved: refetch });
  };

  const setDefaultLanguage = async (locale: LocaleCode) => {
    if (!project) {
      return;
    }
    const result = await languageMutations.setDefaultLanguage(project.id, locale);
    if (!result.success || result.userErrors.length > 0) {
      const fallbackKey = "admin.system.generalSettings.page.defaultLanguageChangeFailed";
      if (!toast.userErrors(result.userErrors, fallbackKey)) {
        toast.error(fallbackKey);
      }
      return;
    }
    await refetch();
    toast.success("admin.system.generalSettings.page.defaultLanguageUpdated");
  };

  const setLanguageActive = async (code: LocaleCode, isActive: boolean) => {
    if (!project) {
      return;
    }
    const result = await languageMutations.setLanguageActive(project.id, code, isActive);
    if (!result.success || result.userErrors.length > 0) {
      const fallbackKey = "admin.system.generalSettings.page.languageActivationChangeFailed";
      if (!toast.userErrors(result.userErrors, fallbackKey)) {
        toast.error(fallbackKey);
      }
      return;
    }
    await refetch();
    toast.success(
      isActive
        ? "admin.system.generalSettings.page.languageActivated"
        : "admin.system.generalSettings.page.languageDeactivated",
    );
  };

  const deleteLanguage = async (code: LocaleCode) => {
    if (!project) {
      return;
    }
    const result = await languageMutations.deleteLanguage(project.id, code);
    if (!result.deletedLocaleCode || result.userErrors.length > 0) {
      const fallbackKey = "admin.system.generalSettings.page.languageDeleteFailed";
      if (!toast.userErrors(result.userErrors, fallbackKey)) {
        toast.error(fallbackKey);
      }
      return;
    }
    await refetch();
    toast.success("admin.system.generalSettings.page.languageDeleted");
  };

  const slotContext = project
    ? {
        orgName: pathParams.getParam("orgName") ?? "",
        projectName: pathParams.getParam("projectName") ?? "",
        projectId: project.id,
      }
    : null;
  const general = project ? (
    <div className={styles.sections}>
      <ProjectContactDetailsCard onEdit={openEditor} project={project} />
      <ProjectDefaultsCard onEdit={openDefaultsEditor} project={project} />
      <ProjectLanguagesCard
        loading={
          languageMutations.deleting ||
          languageMutations.settingDefault ||
          languageMutations.settingActive
        }
        onAdd={openLanguageEditor}
        onDelete={deleteLanguage}
        onSetDefault={setDefaultLanguage}
        onSetActive={setLanguageActive}
        project={project}
      />
      <ProjectDangerZoneCard project={project} />
      {slotContext ? <AdminSlot slot="project.settings.sections" context={slotContext} /> : null}
    </div>
  ) : null;

  return (
    <DataLayout
      fullWidth
      loading={loading && !project}
      name="general-settings"
      title={adminIntl.formatMessage({
        id: "admin.system.generalSettings.page.generalSettings",
      })}
    >
      <div className={styles.content}>
        {error ? (
          <ErrorState
            title={
              <FormattedMessage id="admin.system.generalSettings.page.unableToLoadGeneralSettings" />
            }
            description={error.message}
            onRetry={() => void refetch()}
            testId="general-settings-error"
          />
        ) : null}
        {project ? (
          <>
            {extensionTabs.length > 0 ? (
              <Tabs
                items={[
                  {
                    key: "general",
                    label: adminIntl.formatMessage({
                      id: "admin.system.generalSettings.page.generalTab",
                    }),
                    children: general,
                  },
                  ...extensionTabs.map((contribution) => ({
                    key: `${contribution.extensionKey}:${contribution.descriptor.id}`,
                    label: contribution.descriptor.label,
                    children: slotContext ? (
                      <SlotContribution<"project.settings.tabs">
                        contribution={contribution}
                        context={slotContext}
                      />
                    ) : null,
                  })),
                ]}
              />
            ) : (
              general
            )}
          </>
        ) : null}
      </div>
    </DataLayout>
  );
}
