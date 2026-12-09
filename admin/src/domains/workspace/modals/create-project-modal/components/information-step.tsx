"use client";

import { Controller, useFormContext } from "react-hook-form";
import { Typography, Input } from "antd";
import { useStyles } from "../create-project-modal.styles";
import type { ICreateProjectFormValues } from "../types";
import { FieldLabel } from "zaytra/admin";
import { FormattedMessage, useIntl } from "react-intl";

export function InformationStep() {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const {
    control,
    formState: { errors },
  } = useFormContext<ICreateProjectFormValues>();

  return (
    <div className={styles.formContainer}>
      <Typography.Title level={4} className={styles.title}>
        <FormattedMessage id="admin.workspace.createProjectModal.informationStep.nameYourProject" />
      </Typography.Title>

      <div className={styles.formItem}>
        <FieldLabel className={styles.label} htmlFor="create-project-name" required>
          <FormattedMessage id="admin.workspace.createProjectModal.informationStep.projectName" />
        </FieldLabel>
        <Controller
          name="name"
          control={control}
          rules={{
            required: adminIntl.formatMessage({
              id: "admin.workspace.createProjectModal.informationStep.projectNameIsRequired",
            }),
            minLength: {
              value: 2,
              message: adminIntl.formatMessage({
                id: "admin.workspace.createProjectModal.informationStep.projectNameMustBeAtLeast2Characters",
              }),
            },
          }}
          render={({ field }) => (
            <Input
              {...field}
              id="create-project-name"
              size="large"
              placeholder={adminIntl.formatMessage({
                id: "admin.workspace.createProjectModal.informationStep.enterYourProjectName",
              })}
              status={errors.name ? "error" : undefined}
            />
          )}
        />
        {errors.name && <div className={styles.error}>{errors.name.message}</div>}
        <div className={styles.helper}>
          <FormattedMessage id="admin.workspace.createProjectModal.informationStep.thisWillBeDisplayedToYourUsers" />
        </div>
      </div>
    </div>
  );
}
