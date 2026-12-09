"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { useState } from "react";
import { LuUsers as TeamOutlined, LuTriangleAlert as WarningOutlined } from "react-icons/lu";
import { createStyles } from "antd-style";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { RhfField } from "@/ui-kit/rhf-field";
import { Section } from "zaytra/admin";
import { IdentityFields } from "@/shared/components/identity-fields";
import { MediaField } from "@/shared/components/media-field";
import { useAvatarUpload } from "@/domains/media/hooks/use-avatar-upload";
import { ORGANIZATION_QUERY } from "../../graphql";
import { useApolloClient } from "@apollo/client/react";
import type { IEditOrganizationModalPayload } from "../../modals";
import { FormattedMessage, useIntl } from "react-intl";
import { editOrganizationSchema, type EditOrganizationFormValues } from "./schema";

// ============================================================================
// Styles
// ============================================================================

const useStyles = createStyles(({ token }) => ({
  warning: {
    display: "inline-flex",
    alignItems: "center",
    gap: token.marginXS,
    color: token.colorWarning,
    fontSize: token.fontSizeSM,
  },
}));

// ============================================================================
// Component
// ============================================================================

export const EditOrganizationModal = () => {
  const intl = useIntl();
  const { styles } = useStyles();
  const { payload } = useModalStackContext();
  const typedPayload = payload as IEditOrganizationModalPayload;
  const apolloClient = useApolloClient();
  const { upload } = useAvatarUpload();
  const [logoUploading, setLogoUploading] = useState(false);

  const { form, errors, frameProps } = useModalForm<EditOrganizationFormValues>({
    schema: editOrganizationSchema,
    defaultValues: {
      displayName: typedPayload.displayName,
      slug: typedPayload.slug,
      logo:
        typedPayload.currentLogo && typedPayload.currentLogoId
          ? { id: typedPayload.currentLogoId, url: typedPayload.currentLogo }
          : null,
    },
    successMessage: "admin.workspace.editOrganizationModal.organizationUpdatedSuccessfully",
    fieldMap: { name: "slug" },
    onSubmit: (values) => {
      return typedPayload.onSave?.({
        displayName: values.displayName,
        slug: values.slug,
        logoId: values.logo?.id ?? null,
      });
    },
    onSuccess: () => {
      void apolloClient.refetchQueries({ include: [ORGANIZATION_QUERY] });
    },
  });

  return (
    <ModalFrame
      title={intl.formatMessage({ id: "admin.workspace.editOrganizationModal.editOrganization" })}
      {...frameProps}
      submit={{ ...frameProps.submit, disabled: !form.formState.isDirty || logoUploading }}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      <Section
        title={intl.formatMessage({
          id: "admin.workspace.editOrganizationModal.organizationLogo.heading",
        })}
      >
        <FormStack>
          <RhfField control={form.control} name="logo">
            {({ field }) => (
              <MediaField
                value={field.value}
                onChange={(next) => field.onChange(next)}
                upload={upload}
                onUploadingChange={setLogoUploading}
                shape="rounded"
                fileName="logo"
                placeholderIcon={<TeamOutlined />}
                uploadLabel={intl.formatMessage({
                  id: "admin.workspace.editOrganizationModal.uploadLogo",
                })}
                changeLabel={intl.formatMessage({
                  id: "admin.workspace.editOrganizationModal.changeLogo",
                })}
                cropTitle={intl.formatMessage({
                  id: "admin.workspace.editOrganizationModal.cropLogo",
                })}
                alt={intl.formatMessage({
                  id: "admin.workspace.editOrganizationModal.organizationLogo.alt",
                })}
                hint={intl.formatMessage({
                  id: "admin.workspace.editOrganizationModal.pngJpgOrWebp256256pxRecommended",
                })}
                testId="edit-organization-logo"
              />
            )}
          </RhfField>
        </FormStack>
      </Section>

      <Section
        title={intl.formatMessage({
          id: "admin.workspace.editOrganizationModal.organizationDetails",
        })}
      >
        <IdentityFields
          control={form.control}
          nameField="displayName"
          handleField="slug"
          kind="handle"
          columns={1}
          autoHandle={false}
          initiallyManual
          nameLabel={intl.formatMessage({
            id: "admin.workspace.editOrganizationModal.displayName",
          })}
          namePlaceholder={intl.formatMessage({
            id: "admin.workspace.editOrganizationModal.organizationName",
          })}
          handleLabel={intl.formatMessage({
            id: "admin.workspace.editOrganizationModal.organizationSlug.label",
          })}
          handlePlaceholder={intl.formatMessage({
            id: "admin.workspace.editOrganizationModal.organizationSlug.placeholder",
          })}
          handleHelp={
            <span className={styles.warning}>
              <WarningOutlined />
              <FormattedMessage id="admin.workspace.editOrganizationModal.changingSlugWillBreakExistingLinks" />
            </span>
          }
        />
      </Section>
    </ModalFrame>
  );
};
