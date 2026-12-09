"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { useMemo } from "react";
import { Select } from "antd";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { RhfField } from "@/ui-kit/rhf-field";
import { Section } from "zaytra/admin";
import { useIntl } from "react-intl";
import { useUpdateGeneralSettings } from "../../hooks";
import { mapProjectDefaultsInput } from "../../mappers";
import type { EditProjectDefaultsModalPayload } from "../../modals";
import type { ProjectDefaultsFormValues } from "../../types";
import { getTimeZoneOptions } from "../../utils";
import { projectDefaultsSchema } from "./schema";

export const ProjectDefaultsModal = () => {
  const intl = useIntl();
  const { payload } = useModalStackContext();
  const typedPayload = payload as EditProjectDefaultsModalPayload;
  const { project } = typedPayload;
  const updateMutation = useUpdateGeneralSettings();
  const timeZoneOptions = useMemo(() => getTimeZoneOptions(), []);

  const { form, errors, frameProps } = useModalForm<ProjectDefaultsFormValues>({
    schema: projectDefaultsSchema,
    defaultValues: {
      timezone: project.defaults.timezone,
    },
    successMessage: "admin.system.generalSettings.projectDefaultsModal.projectDefaultsUpdated",
    onSubmit: async (values) => {
      const result = await updateMutation.updateProject({
        projectId: project.id,
        operations: mapProjectDefaultsInput(values),
      });
      const operationErrors = result.operationResults.flatMap(({ applied, errors: operation }) =>
        applied ? [] : operation,
      );
      const mutationErrors = [...result.userErrors, ...operationErrors];

      if (mutationErrors.length > 0) {
        return {
          userErrors: mutationErrors.filter(
            ({ message }, index) =>
              mutationErrors.findIndex((error) => error.message === message) === index,
          ),
        };
      }
      if (!result.data) {
        throw new Error(
          updateMutation.error?.message ??
            intl.formatMessage({
              id: "admin.system.generalSettings.projectDefaultsModal.saveFailed",
            }),
        );
      }

      await typedPayload.onSaved?.();
    },
  });

  return (
    <ModalFrame
      title={intl.formatMessage({
        id: "admin.system.generalSettings.projectDefaultsModal.editProjectDefaults",
      })}
      {...frameProps}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      <Section
        title={intl.formatMessage({
          id: "admin.system.generalSettings.projectDefaultsModal.regionalDefaults",
        })}
      >
        <FormStack>
          <RhfField
            control={form.control}
            name="timezone"
            label={intl.formatMessage({
              id: "admin.system.generalSettings.projectDefaultsModal.timeZone",
            })}
            help={intl.formatMessage({
              id: "admin.system.generalSettings.projectDefaultsModal.timeZoneHelp",
            })}
          >
            {({ field }) => (
              <Select
                {...field}
                optionFilterProp="label"
                options={timeZoneOptions}
                placeholder={intl.formatMessage({
                  id: "admin.system.generalSettings.projectDefaultsModal.selectTimeZone",
                })}
                showSearch
              />
            )}
          </RhfField>
        </FormStack>
      </Section>
    </ModalFrame>
  );
};
