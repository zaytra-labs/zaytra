/**
 * @e2eScope Profile
 * @e2e UI-pfav — Crop, save and remove the photo
 * @e2e UI-pflc — Choose the interface language in the window
 * @e2e UI-pfer — Keep the text of a profile that could not be saved
 */
"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { useState } from "react";
import { LuUser as UserOutlined } from "react-icons/lu";
import { useModalStackContext, ModalFrame, useModalForm } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { FormRow, Section, Input, SelectField } from "zaytra/admin";
import { RhfField } from "@/ui-kit/rhf-field";
import { MediaField } from "@/shared/components/media-field";
import { localeOptions } from "./constants";
import { useAvatarUpload } from "@/domains/media/hooks/use-image-upload";
import { CURRENT_USER_QUERY } from "@/domains/auth/graphql";
import { useApolloClient } from "@apollo/client/react";
import type { IEditProfileModalPayload } from "../../modals";
import { useIntl } from "react-intl";
import { createEditProfileSchema, type EditProfileFormValues } from "./schema";

// ============================================================================
// Component
// ============================================================================

export const EditProfileModal = () => {
  const intl = useIntl();
  const { payload } = useModalStackContext();
  const typedPayload = payload as IEditProfileModalPayload;
  const apolloClient = useApolloClient();
  const { upload } = useAvatarUpload();
  const [avatarUploading, setAvatarUploading] = useState(false);

  const initialAvatarId = typedPayload.currentAvatarId || null;

  const { form, errors, frameProps } = useModalForm<EditProfileFormValues>({
    schema: createEditProfileSchema(typedPayload),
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
      <RhfField
        control={form.control}
        name="avatar"
        group
        label={intl.formatMessage({ id: "admin.profile.editProfileModal.profilePhoto" })}
      >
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
                  aria-invalid={status === "error" || undefined}
                  {...field}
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
                  aria-invalid={status === "error" || undefined}
                  {...field}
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
              <SelectField
                invalid={status === "error"}
                {...field}
                data-testid="edit-profile-locale-select"
                options={localeOptions.map(({ value, labelId }) => ({
                  value,
                  label: intl.formatMessage({ id: labelId }),
                }))}
              />
            )}
          </RhfField>
        </FormStack>
      </Section>
    </ModalFrame>
  );
};
