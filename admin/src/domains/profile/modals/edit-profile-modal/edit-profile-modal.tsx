"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { useState } from "react";
import { Input, Select } from "antd";
import { LuUser as UserOutlined } from "react-icons/lu";
import { createStyles } from "antd-style";
import { useModalStackContext, ModalFrame, useModalForm } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { FormRow } from "zaytra/admin";
import { RhfField } from "@/ui-kit/rhf-field";
import { Section } from "zaytra/admin";
import { MediaField } from "@/shared/components/media-field";
import { localeOptions } from "./constants";
import { useAvatarUpload } from "@/domains/media/hooks/use-avatar-upload";
import { CURRENT_USER_QUERY } from "@/domains/auth/graphql";
import { useApolloClient } from "@apollo/client/react";
import type { IEditProfileModalPayload } from "../../modals";
import { useIntl } from "react-intl";
import { editProfileSchema, type EditProfileFormValues } from "./schema";

// ============================================================================
// Styles
// ============================================================================

const useStyles = createStyles({
  selectFullWidth: {
    width: "100%",
  },
});

// ============================================================================
// Component
// ============================================================================

export const EditProfileModal = () => {
  const intl = useIntl();
  const { styles } = useStyles();
  const { payload } = useModalStackContext();
  const typedPayload = payload as IEditProfileModalPayload;
  const apolloClient = useApolloClient();
  const { upload } = useAvatarUpload();
  const [avatarUploading, setAvatarUploading] = useState(false);

  const initialAvatarId = typedPayload.currentAvatarId || null;

  const { form, errors, frameProps } = useModalForm<EditProfileFormValues>({
    schema: editProfileSchema,
    defaultValues: {
      firstName: typedPayload.firstName,
      lastName: typedPayload.lastName,
      locale: typedPayload.locale,
      avatar:
        typedPayload.currentAvatar && initialAvatarId
          ? { id: initialAvatarId, url: typedPayload.currentAvatar }
          : null,
    },
    onSubmit: (values) => {
      const avatarId = values.avatar?.id ?? null;
      return typedPayload.onSave?.({
        firstName: values.firstName,
        lastName: values.lastName,
        avatarId: avatarId !== initialAvatarId ? avatarId : undefined,
        locale: values.locale,
      });
    },
    onSuccess: () => {
      void apolloClient.refetchQueries({ include: [CURRENT_USER_QUERY] });
    },
  });

  return (
    <ModalFrame
      title={intl.formatMessage({ id: "admin.profile.editProfileModal.editProfile" })}
      {...frameProps}
      submit={{ ...frameProps.submit, disabled: !form.formState.isDirty || avatarUploading }}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      <Section title={intl.formatMessage({ id: "admin.profile.editProfileModal.profilePhoto" })}>
        <FormStack>
          <RhfField control={form.control} name="avatar">
            {({ field }) => (
              <MediaField
                value={field.value}
                onChange={(next) => field.onChange(next)}
                upload={upload}
                onUploadingChange={setAvatarUploading}
                shape="circle"
                fileName="avatar"
                placeholderIcon={<UserOutlined />}
                uploadLabel={intl.formatMessage({
                  id: "admin.profile.editProfileModal.uploadPhoto",
                })}
                changeLabel={intl.formatMessage({
                  id: "admin.profile.editProfileModal.changePhoto",
                })}
                cropTitle={intl.formatMessage({ id: "admin.profile.editProfileModal.cropPhoto" })}
                alt={intl.formatMessage({ id: "admin.profile.editProfileModal.profile" })}
                hint={intl.formatMessage({
                  id: "admin.profile.editProfileModal.pngJpgOrWebp256256pxRecommended",
                })}
                testId="edit-profile-avatar"
              />
            )}
          </RhfField>
        </FormStack>
      </Section>

      <Section
        title={intl.formatMessage({ id: "admin.profile.editProfileModal.personalInformation" })}
      >
        <FormStack>
          <FormRow>
            <RhfField
              control={form.control}
              name="firstName"
              label={intl.formatMessage({ id: "admin.profile.editProfileModal.firstName.label" })}
            >
              {({ field, status }) => (
                <Input
                  {...field}
                  status={status}
                  data-testid="edit-profile-first-name-input"
                  placeholder={intl.formatMessage({
                    id: "admin.profile.editProfileModal.firstName.placeholder",
                  })}
                />
              )}
            </RhfField>
            <RhfField
              control={form.control}
              name="lastName"
              label={intl.formatMessage({ id: "admin.profile.editProfileModal.lastName.label" })}
            >
              {({ field, status }) => (
                <Input
                  {...field}
                  status={status}
                  data-testid="edit-profile-last-name-input"
                  placeholder={intl.formatMessage({
                    id: "admin.profile.editProfileModal.lastName.placeholder",
                  })}
                />
              )}
            </RhfField>
          </FormRow>
          <RhfField
            control={form.control}
            name="locale"
            label={intl.formatMessage({ id: "admin.profile.editProfileModal.language" })}
          >
            {({ field, status }) => (
              <Select
                {...field}
                status={status}
                data-testid="edit-profile-locale-select"
                options={localeOptions.map(({ value, labelId }) => ({
                  value,
                  label: intl.formatMessage({ id: labelId }),
                }))}
                className={styles.selectFullWidth}
              />
            )}
          </RhfField>
        </FormStack>
      </Section>
    </ModalFrame>
  );
};
