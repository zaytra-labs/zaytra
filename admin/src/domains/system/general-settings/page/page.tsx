/**
 * @e2eScope Projects
 * @e2e UI-prjs — Rename a project and delete it after its handle is typed
 * @e2e UI-prjg — Move the project to another handle and guard its deletion
 * @e2e UI-prje — Load the project settings again after a failure
 */
"use client";

import { ItemTabs } from "@/ui-kit/item-tabs";
import { ErrorState } from "zaytra/admin";
import { AdminSlot, SlotContribution, useSlotContributions } from "@/domains/apps";
import { usePathParams } from "@/registry";
import { DataLayout } from "@/layouts/data";
import { ProjectIdentityCard, ProjectDangerZoneCard } from "../components";
import { useGeneralSettings } from "../hooks";
import { useEditProjectSettingsModal } from "../modals";
import { FormattedMessage, useIntl } from "react-intl";

const styles = {
  content: "flex flex-col gap-6",
  sections: "flex flex-col gap-6",
};

export default function GeneralSettingsPage() {
  const adminIntl = useIntl();
  const { project, loading, error, refetch } = useGeneralSettings();
  const editProjectSettingsModal = useEditProjectSettingsModal();
  const extensionTabs = useSlotContributions("project.settings.tabs");
  const pathParams = usePathParams();

  const openEditor = () => {
    if (project) {
      editProjectSettingsModal.push({ project, onSaved: refetch });
    }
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
      <ProjectIdentityCard onEdit={openEditor} project={project} />
      <ProjectDangerZoneCard project={project} />
      {slotContext ? <AdminSlot slot="project.settings.sections" context={slotContext} /> : null}
    </div>
  ) : null;

  return (
    <DataLayout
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
              <ItemTabs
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
