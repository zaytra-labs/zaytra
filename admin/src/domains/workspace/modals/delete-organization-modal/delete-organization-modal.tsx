"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { useMemo } from "react";
import { Input, Typography, List } from "antd";
import { createStyles } from "antd-style";
import { FormattedMessage, useIntl } from "react-intl";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { InfoNote } from "zaytra/admin";
import { RhfField } from "@/ui-kit/rhf-field";
import { Section } from "zaytra/admin";
import type { IDeleteOrganizationModalPayload } from "../../modals";
import { createDeleteOrganizationSchema, type DeleteOrganizationFormValues } from "./schema";

const useStyles = createStyles(({ token }) => ({
  warning: {
    marginBottom: token.marginMD,
  },
  warningList: {
    marginBottom: token.marginMD,
  },
  confirmText: {
    fontFamily: "monospace",
    backgroundColor: token.colorBgLayout,
    padding: "2px 6px",
    borderRadius: token.borderRadiusSM,
  },
}));

const CONSEQUENCE_IDS = [
  "admin.workspace.deleteOrganizationModal.consequences.removeMembers",
  "admin.workspace.deleteOrganizationModal.consequences.deleteProjects",
  "admin.workspace.deleteOrganizationModal.consequences.cancelSubscriptions",
] as const;

export const DeleteOrganizationModal = () => {
  const intl = useIntl();
  const { styles } = useStyles();
  const { payload } = useModalStackContext();
  const typedPayload = payload as IDeleteOrganizationModalPayload;
  const { organizationName, organizationSlug } = typedPayload;

  const confirmationText = `delete ${organizationSlug}`;
  const schema = useMemo(
    () => createDeleteOrganizationSchema(confirmationText),
    [confirmationText],
  );

  const { form, errors, frameProps } = useModalForm<DeleteOrganizationFormValues>({
    schema,
    defaultValues: { confirmation: "" },
    submitKind: "delete",
    trackDirty: false,
    successMessage: "admin.workspace.deleteOrganizationModal.organizationDeleted",
    onSubmit: () => typedPayload.onDelete?.(),
  });

  const confirmationValue = form.watch("confirmation");
  const isConfirmed = confirmationValue === confirmationText;

  return (
    <ModalFrame
      title={intl.formatMessage({
        id: "admin.workspace.deleteOrganizationModal.deleteOrganization",
      })}
      {...frameProps}
      submit={{ ...frameProps.submit, disabled: !isConfirmed }}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      <Section tone="danger">
        <FormStack>
          <InfoNote className={styles.warning}>
            <FormattedMessage id="admin.workspace.deleteOrganizationModal.dangerThisActionIsPermanentAndIrreversible" />
          </InfoNote>

          <Typography.Paragraph>
            <FormattedMessage
              id="admin.workspace.deleteOrganizationModal.intro"
              values={{ name: organizationName, strong: (chunks) => <strong>{chunks}</strong> }}
            />
          </Typography.Paragraph>

          <List
            className={styles.warningList}
            size="small"
            dataSource={[...CONSEQUENCE_IDS]}
            renderItem={(id) => (
              <List.Item>
                <Typography.Text type="danger">• {intl.formatMessage({ id })}</Typography.Text>
              </List.Item>
            )}
          />

          <RhfField
            control={form.control}
            name="confirmation"
            label={
              <>
                <FormattedMessage id="admin.workspace.deleteOrganizationModal.type" />{" "}
                <span className={styles.confirmText}>{confirmationText}</span>{" "}
                <FormattedMessage id="admin.workspace.deleteOrganizationModal.toConfirm" />
              </>
            }
          >
            {({ field, status }) => (
              <Input
                {...field}
                placeholder={confirmationText}
                status={status ?? (confirmationValue && !isConfirmed ? "error" : undefined)}
              />
            )}
          </RhfField>
        </FormStack>
      </Section>
    </ModalFrame>
  );
};
