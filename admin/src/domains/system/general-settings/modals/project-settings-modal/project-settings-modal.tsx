"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { useMemo } from "react";
import { useFieldArray, useWatch } from "react-hook-form";
import { Button, Input, Select, Upload } from "antd";
import { createStyles } from "antd-style";
import { LuDiamond, LuImage, LuPanelTop, LuPlus, LuTrash2 } from "react-icons/lu";
import type { IconType } from "react-icons";
import { FormattedMessage, useIntl } from "react-intl";
import { shopCountries } from "@/defs/localization";
import { useUploadFiles } from "@/domains/media/hooks";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { FormField } from "@/ui-kit/form-field";
import { FormRow } from "zaytra/admin";
import { RhfField } from "@/ui-kit/rhf-field";
import { Section } from "zaytra/admin";
import { useToast } from "zaytra/admin";
import { useUpdateGeneralSettings } from "../../hooks";
import { mapProjectSettingsInput } from "../../mappers";
import type { EditProjectSettingsModalPayload } from "../../modals";
import type { ProjectSettingsFormValues } from "../../types";
import { createProjectSettingsSchema } from "./schema";

const SOCIAL_PLATFORM_OPTIONS = [
  "Instagram",
  "Facebook",
  "X",
  "TikTok",
  "YouTube",
  "LinkedIn",
  "Pinterest",
].map((platform) => ({ label: platform, value: platform }));

const useStyles = createStyles(({ token }) => ({
  phoneRow: {
    display: "flex",
    gap: 8,
    marginBottom: 8,
  },
  grow: {
    flex: 1,
  },
  uploadTarget: {
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    height: 56,
    padding: 7,
    overflow: "hidden",
    textAlign: "left",
    background: token.colorBgContainer,
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadius,
    cursor: "pointer",
    "&:hover": {
      borderColor: token.colorPrimaryBorder,
    },
  },
  uploadIcon: {
    display: "flex",
    flex: "0 0 auto",
    alignItems: "center",
    justifyContent: "center",
    width: 40,
    height: 40,
    overflow: "hidden",
    color: token.colorPrimary,
    fontSize: 16,
    background: token.colorPrimaryBg,
    borderRadius: token.borderRadius,
  },
  uploadPreview: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
  },
  uploadCopy: {
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
  },
  uploadTitle: {
    fontSize: 13,
    fontWeight: 600,
    lineHeight: "20px",
  },
  uploadHint: {
    overflow: "hidden",
    color: token.colorTextSecondary,
    fontSize: 11,
    lineHeight: "16px",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  colorField: {
    display: "flex",
    alignItems: "center",
    height: 42,
    padding: "6px 7px",
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadius,
  },
  colorPicker: {
    flex: "0 0 auto",
    width: 28,
    height: 28,
    padding: 0,
    overflow: "hidden",
    border: 0,
    borderRadius: 5,
    cursor: "pointer",
    "&::-webkit-color-swatch-wrapper": { padding: 0 },
    "&::-webkit-color-swatch": { border: 0, borderRadius: 5 },
  },
  colorText: {
    flex: 1,
    border: 0,
    boxShadow: "none",
    "&:focus, &:hover": {
      border: 0,
      boxShadow: "none",
    },
  },
  socialRow: {
    display: "flex",
    gap: 8,
    marginBottom: 8,
    "@media (max-width: 680px)": {
      flexDirection: "column",
    },
  },
  socialPlatform: {
    flex: "0 0 180px",
    width: 180,
    "@media (max-width: 680px)": {
      flex: "auto",
      width: "100%",
    },
  },
}));

interface BrandUploadProps {
  acceptHint: string;
  icon: IconType;
  imageUrl: string | null;
  loading: boolean;
  onUpload: (file: File) => void;
}

const BrandUpload = ({
  acceptHint,
  icon: UploadIcon,
  imageUrl,
  loading,
  onUpload,
}: BrandUploadProps) => {
  const { styles } = useStyles();
  return (
    <Upload
      accept="image/heic,image/webp,image/svg+xml,image/png,image/jpeg"
      beforeUpload={(file) => {
        onUpload(file);
        return false;
      }}
      disabled={loading}
      showUploadList={false}
    >
      <div className={styles.uploadTarget}>
        <span className={styles.uploadIcon}>
          {imageUrl ? (
            <img alt="" className={styles.uploadPreview} src={imageUrl} />
          ) : (
            <UploadIcon />
          )}
        </span>
        <span className={styles.uploadCopy}>
          <span className={styles.uploadTitle}>
            {loading ? (
              <FormattedMessage id="admin.system.generalSettings.projectSettingsModal.uploading" />
            ) : imageUrl ? (
              <FormattedMessage id="admin.system.generalSettings.projectSettingsModal.changeImage" />
            ) : (
              <FormattedMessage id="admin.system.generalSettings.projectSettingsModal.uploadImage" />
            )}
          </span>
          <span className={styles.uploadHint}>{acceptHint}</span>
        </span>
      </div>
    </Upload>
  );
};

export const ProjectSettingsModal = () => {
  const intl = useIntl();
  const { styles } = useStyles();
  const toast = useToast();
  const { payload } = useModalStackContext();
  const typedPayload = payload as EditProjectSettingsModalPayload;
  const { section, project } = typedPayload;
  const updateMutation = useUpdateGeneralSettings();
  const uploadMutation = useUploadFiles();
  const schema = useMemo(() => createProjectSettingsSchema(section), [section]);

  const { form, errors, frameProps } = useModalForm<ProjectSettingsFormValues>({
    schema,
    defaultValues: {
      name: project.contactDetails.name,
      slug: project.contactDetails.slug,
      email: project.contactDetails.email ?? "",
      phoneNumbers: project.contactDetails.phoneNumbers.length
        ? project.contactDetails.phoneNumbers.map((value) => ({ value }))
        : [{ value: "" }],
      companyName: project.address?.companyName ?? "",
      countryCode: project.address?.countryCode ?? "UA",
      addressLine1: project.address?.addressLine1 ?? "",
      addressLine2: project.address?.addressLine2 ?? "",
      city: project.address?.city ?? "",
      administrativeArea: project.address?.administrativeArea ?? "",
      postalCode: project.address?.postalCode ?? "",
      primaryColor: project.brand.primaryColor,
      secondaryColor: project.brand.secondaryColor,
      slogan: project.brand.slogan ?? "",
      shortDescription: project.brand.shortDescription ?? "",
      socialLinks: project.brand.socialLinks.length
        ? project.brand.socialLinks.map(({ platform, url }) => ({ platform, url }))
        : [{ platform: "", url: "" }],
      defaultLogoId: project.brand.defaultLogo?.id ?? null,
      defaultLogoUrl: project.brand.defaultLogo?.url ?? null,
      squareLogoId: project.brand.squareLogo?.id ?? null,
      squareLogoUrl: project.brand.squareLogo?.url ?? null,
      coverImageId: project.brand.coverImage?.id ?? null,
      coverImageUrl: project.brand.coverImage?.url ?? null,
    },
    successMessage:
      section === "brand"
        ? "admin.system.projectSettings.brandUpdated"
        : "admin.system.projectSettings.informationUpdated",
    onSubmit: async (values) => {
      const operations = mapProjectSettingsInput(section, values, project);
      const result = await updateMutation.updateProject({ projectId: project.id, operations });

      const operationErrors = result.operationResults.flatMap(
        ({ applied, errors: errorsForOperation }) => (applied ? [] : errorsForOperation),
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
            intl.formatMessage({ id: "admin.system.projectSettings.saveFailed" }),
        );
      }

      await typedPayload.onSaved?.();
    },
  });

  const { control, setValue } = form;
  const phones = useFieldArray({ control, name: "phoneNumbers" });
  const socialLinks = useFieldArray({ control, name: "socialLinks" });
  const [defaultLogoUrl, squareLogoUrl, coverImageUrl] = useWatch({
    control,
    name: ["defaultLogoUrl", "squareLogoUrl", "coverImageUrl"],
  });

  const uploadBrandImage = async (
    file: File,
    idField: "defaultLogoId" | "squareLogoId" | "coverImageId",
    urlField: "defaultLogoUrl" | "squareLogoUrl" | "coverImageUrl",
  ) => {
    const result = await uploadMutation.uploadFile(file);
    if (!result.file) {
      if (!toast.userErrors(result.userErrors, "admin.system.projectSettings.imageUploadFailed")) {
        toast.error("admin.system.projectSettings.imageUploadFailed");
      }
      return;
    }
    setValue(idField, result.file.id, { shouldDirty: true });
    setValue(urlField, result.file.url, { shouldDirty: true });
  };

  const textField = (
    name:
      | "name"
      | "slug"
      | "email"
      | "companyName"
      | "addressLine1"
      | "addressLine2"
      | "city"
      | "postalCode",
    label: string,
    options: { hint?: string; required?: boolean } = {},
  ) => (
    <RhfField
      control={control}
      name={name}
      label={label}
      help={options.hint}
      required={options.required}
    >
      {({ field, status }) => (
        <Input
          {...field}
          status={status}
          placeholder={intl.formatMessage(
            { id: "admin.system.projectSettings.enterField" },
            { field: label.toLocaleLowerCase() },
          )}
        />
      )}
    </RhfField>
  );

  const colorField = (name: "primaryColor" | "secondaryColor", label: string, hint: string) => (
    <RhfField control={control} name={name} group required label={label} help={hint}>
      {({ field }) => (
        <div className={styles.colorField}>
          <input
            type="color"
            className={styles.colorPicker}
            value={field.value}
            onChange={field.onChange}
            aria-label={label}
          />
          <Input {...field} className={styles.colorText} placeholder="#000000" />
        </div>
      )}
    </RhfField>
  );

  const renderContact = () => (
    <Section
      title={intl.formatMessage({
        id: "admin.system.generalSettings.projectSettingsModal.projectContactDetails",
      })}
    >
      <FormStack>
        <FormRow>
          {textField(
            "name",
            intl.formatMessage({ id: "admin.system.projectSettings.projectName" }),
            {
              hint: "admin.system.projectSettings.projectName.hint",
              required: true,
            },
          )}
          {textField(
            "slug",
            intl.formatMessage({ id: "admin.system.projectSettings.projectSlug" }),
            {
              hint: "admin.system.projectSettings.projectSlug.hint",
              required: true,
            },
          )}
        </FormRow>
        <FormRow columns={1}>
          {textField(
            "email",
            intl.formatMessage({ id: "admin.system.projectSettings.projectEmail" }),
            {
              hint: "admin.system.projectSettings.projectEmail.hint",
            },
          )}
          <FormField
            group
            label={intl.formatMessage({
              id: "admin.system.generalSettings.projectSettingsModal.phoneNumbers",
            })}
          >
            {phones.fields.map((phone, index) => (
              <RhfField
                key={phone.id}
                control={control}
                name={`phoneNumbers.${index}.value`}
                label={intl.formatMessage(
                  { id: "admin.system.generalSettings.projectSettingsModal.phoneNumber" },
                  { number: index + 1 },
                )}
              >
                {({ field, status }) => (
                  <div className={styles.phoneRow}>
                    <Input
                      {...field}
                      className={styles.grow}
                      placeholder={intl.formatMessage({
                        id: "admin.system.projectSettings.phone.placeholder",
                      })}
                      status={status}
                    />
                    <Button
                      aria-label={intl.formatMessage(
                        {
                          id: "admin.system.generalSettings.projectSettingsModal.removePhoneNumberValue0",
                        },
                        { value0: index + 1 },
                      )}
                      icon={<LuTrash2 />}
                      onClick={() => phones.remove(index)}
                    />
                  </div>
                )}
              </RhfField>
            ))}
            <Button
              icon={<LuPlus />}
              onClick={() => phones.append({ value: "" })}
              size="small"
              type="link"
            >
              <FormattedMessage id="admin.system.generalSettings.projectSettingsModal.addPhoneNumber" />
            </Button>
          </FormField>
        </FormRow>
      </FormStack>
    </Section>
  );

  const renderAddress = () => (
    <Section
      title={intl.formatMessage({
        id: "admin.system.generalSettings.projectSettingsModal.projectAddress",
      })}
    >
      <FormStack>
        <FormRow columns={1}>
          {textField(
            "companyName",
            intl.formatMessage({ id: "admin.system.projectSettings.companyName" }),
            { hint: "admin.system.projectSettings.companyName.hint" },
          )}
          <FormField
            label={intl.formatMessage({
              id: "admin.system.generalSettings.projectSettingsModal.countryRegion",
            })}
            help={intl.formatMessage({
              id: "admin.system.generalSettings.projectSettingsModal.changeCountryInBusinessDetails",
            })}
          >
            <Input
              disabled
              value={
                shopCountries.find(({ value }) => value === project.address?.countryCode)?.name ??
                project.address?.countryCode ??
                intl.formatMessage({ id: "admin.system.projectSettings.defaultCountry" })
              }
            />
          </FormField>
          {textField(
            "addressLine1",
            intl.formatMessage({ id: "admin.system.projectSettings.address" }),
          )}
          {textField(
            "addressLine2",
            intl.formatMessage({ id: "admin.system.projectSettings.address2" }),
          )}
        </FormRow>
        <FormRow>
          {textField("city", intl.formatMessage({ id: "admin.system.projectSettings.city" }))}
          {textField(
            "postalCode",
            intl.formatMessage({ id: "admin.system.projectSettings.postalCode" }),
          )}
        </FormRow>
      </FormStack>
    </Section>
  );

  const renderBrand = () => (
    <>
      <Section
        title={intl.formatMessage({
          id: "admin.system.generalSettings.projectSettingsModal.logos",
        })}
      >
        <FormRow>
          <FormField
            group
            label={intl.formatMessage({
              id: "admin.system.generalSettings.projectSettingsModal.defaultLogo",
            })}
            help={intl.formatMessage({
              id: "admin.system.generalSettings.projectSettingsModal.usedForMostCommonLogoApplications",
            })}
          >
            <BrandUpload
              acceptHint={intl.formatMessage({
                id: "admin.system.projectSettings.logo.acceptHint",
              })}
              icon={LuPanelTop}
              imageUrl={defaultLogoUrl}
              loading={uploadMutation.loading}
              onUpload={(file) => void uploadBrandImage(file, "defaultLogoId", "defaultLogoUrl")}
            />
          </FormField>
          <FormField
            group
            label={intl.formatMessage({
              id: "admin.system.generalSettings.projectSettingsModal.squareLogo",
            })}
            help={intl.formatMessage({
              id: "admin.system.generalSettings.projectSettingsModal.usedBySocialChannelsMayBeCroppedIntoACi",
            })}
          >
            <BrandUpload
              acceptHint={intl.formatMessage({
                id: "admin.system.projectSettings.icon.acceptHint",
              })}
              icon={LuDiamond}
              imageUrl={squareLogoUrl}
              loading={uploadMutation.loading}
              onUpload={(file) => void uploadBrandImage(file, "squareLogoId", "squareLogoUrl")}
            />
          </FormField>
        </FormRow>
      </Section>

      <Section
        title={intl.formatMessage({
          id: "admin.system.generalSettings.projectSettingsModal.colors",
        })}
      >
        <FormRow>
          {colorField(
            "primaryColor",
            intl.formatMessage({ id: "admin.system.projectSettings.primaryColor" }),
            intl.formatMessage({ id: "admin.system.projectSettings.primaryColor.hint" }),
          )}
          {colorField(
            "secondaryColor",
            intl.formatMessage({ id: "admin.system.projectSettings.secondaryColor" }),
            intl.formatMessage({ id: "admin.system.projectSettings.secondaryColor.hint" }),
          )}
        </FormRow>
      </Section>

      <Section
        title={intl.formatMessage({
          id: "admin.system.generalSettings.projectSettingsModal.coverAndCopy",
        })}
      >
        <FormStack>
          <FormRow columns={1}>
            <FormField
              group
              label={intl.formatMessage({
                id: "admin.system.generalSettings.projectSettingsModal.coverImage",
              })}
              help={intl.formatMessage({
                id: "admin.system.generalSettings.projectSettingsModal.keyImageRepresentingYourBrandInProfilePag",
              })}
            >
              <BrandUpload
                acceptHint={intl.formatMessage({
                  id: "admin.system.projectSettings.cover.acceptHint",
                })}
                icon={LuImage}
                imageUrl={coverImageUrl}
                loading={uploadMutation.loading}
                onUpload={(file) => void uploadBrandImage(file, "coverImageId", "coverImageUrl")}
              />
            </FormField>
          </FormRow>
          <FormRow>
            <RhfField
              control={control}
              name="slogan"
              label={intl.formatMessage({
                id: "admin.system.generalSettings.projectSettingsModal.slogan",
              })}
              help={intl.formatMessage({
                id: "admin.system.generalSettings.projectSettingsModal.brandStatementOrTaglineOftenUsedWithYour",
              })}
            >
              {({ field }) => (
                <Input
                  {...field}
                  placeholder={intl.formatMessage({
                    id: "admin.system.generalSettings.projectSettingsModal.sloganPlaceholder",
                  })}
                />
              )}
            </RhfField>
            <RhfField
              control={control}
              name="shortDescription"
              label={intl.formatMessage({
                id: "admin.system.generalSettings.projectSettingsModal.shortDescription",
              })}
              help={intl.formatMessage({
                id: "admin.system.generalSettings.projectSettingsModal.descriptionOfYourBusinessUsedInBiosAndLi",
              })}
            >
              {({ field }) => (
                <Input.TextArea
                  {...field}
                  autoSize={{ minRows: 2, maxRows: 4 }}
                  placeholder={intl.formatMessage({
                    id: "admin.system.generalSettings.projectSettingsModal.aShortIntroductionToYourBusiness",
                  })}
                />
              )}
            </RhfField>
          </FormRow>
        </FormStack>
      </Section>

      <Section
        title={intl.formatMessage({
          id: "admin.system.generalSettings.projectSettingsModal.socialLinks",
        })}
        description={intl.formatMessage({
          id: "admin.system.generalSettings.projectSettingsModal.linksForYourBusinessOftenUsedInTheTheme",
        })}
      >
        {socialLinks.fields.map((socialLink, index) => (
          <div className={styles.socialRow} key={socialLink.id}>
            <RhfField
              control={control}
              name={`socialLinks.${index}.platform`}
              label={intl.formatMessage({
                id: "admin.system.generalSettings.projectSettingsModal.socialPlatform",
              })}
            >
              {({ field }) => (
                <Select
                  {...field}
                  allowClear
                  className={styles.socialPlatform}
                  options={SOCIAL_PLATFORM_OPTIONS}
                  placeholder={intl.formatMessage({
                    id: "admin.system.generalSettings.projectSettingsModal.instagram",
                  })}
                />
              )}
            </RhfField>
            <div className={styles.grow}>
              <RhfField
                control={control}
                name={`socialLinks.${index}.url`}
                label={intl.formatMessage({
                  id: "admin.system.generalSettings.projectSettingsModal.socialUrl",
                })}
              >
                {({ field, status }) => (
                  <Input
                    {...field}
                    placeholder={intl.formatMessage({
                      id: "admin.system.generalSettings.projectSettingsModal.httpsInstagramComZaytra",
                    })}
                    status={status}
                  />
                )}
              </RhfField>
            </div>
          </div>
        ))}
      </Section>
    </>
  );

  return (
    <ModalFrame
      title={
        section === "brand"
          ? intl.formatMessage({ id: "admin.system.generalSettings.projectSettingsModal.brand" })
          : intl.formatMessage({
              id: "admin.system.generalSettings.projectSettingsModal.editProjectInformation",
            })
      }
      submit={{ ...frameProps.submit, disabled: uploadMutation.loading }}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      {section === "contact" ? renderContact() : null}
      {section === "address" ? renderAddress() : null}
      {section === "brand" ? renderBrand() : null}
    </ModalFrame>
  );
};
