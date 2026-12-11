"use client";

import { useCallback, useRef } from "react";
import { Controller, useFormContext, useWatch } from "react-hook-form";
import { Typography, Select, Tag } from "antd";
import type { CustomTagProps, BaseSelectRef } from "@rc-component/select/lib/BaseSelect";
import { useStyles } from "../create-project-modal.styles";
import type { ICreateProjectFormValues } from "../types";
import { FieldLabel } from "zaytra/admin";
import {
  shopCountries,
  shopLocales,
  countryLocalizationCompatibility,
  type CountryCode,
} from "@/defs/localization";
import { FormattedMessage, useIntl } from "react-intl";

export function LocalizationStep() {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const selectRef = useRef<BaseSelectRef>(null);
  const {
    control,
    clearErrors,
    getValues,
    setValue,
    formState: { errors },
  } = useFormContext<ICreateProjectFormValues>();
  const country = useWatch({ control, name: "country" });

  const handleChange = useCallback(() => {
    selectRef.current?.blur();
  }, []);

  const handleCountryChange = useCallback(
    (value: CountryCode) => {
      const compatibility = countryLocalizationCompatibility[value];

      setValue("locales", [...compatibility.locales], { shouldDirty: true });
      clearErrors(["locales"]);
    },
    [clearErrors, setValue],
  );

  const tagRender = (props: CustomTagProps) => {
    const selectedItems = getValues("locales") || [];
    const isFirst = selectedItems[0] === props.value;

    return (
      <Tag
        closable={props.closable}
        onClose={props.onClose}
        variant="outlined"
        color={isFirst ? "blue" : undefined}
        className={styles.localeTag}
      >
        <Typography.Text strong={isFirst}>{props.label}</Typography.Text>
      </Tag>
    );
  };

  const countryOptions = shopCountries
    .map((c) => ({ value: c.value, label: c.name }))
    .toSorted((a, b) => a.label.localeCompare(b.label));

  const localeOptions = shopLocales
    .map((l) => ({ value: l.value, label: l.name }))
    .toSorted((a, b) => a.label.localeCompare(b.label));

  return (
    <div className={styles.formContainer}>
      <Typography.Title level={4} className={styles.title}>
        <FormattedMessage id="admin.workspace.createProjectModal.localizationStep.configureLocalization" />
      </Typography.Title>

      <div className={styles.formItem}>
        <FieldLabel className={styles.label} htmlFor="create-project-country" required>
          <FormattedMessage id="admin.workspace.createProjectModal.localizationStep.country" />
        </FieldLabel>
        <Controller
          name="country"
          control={control}
          rules={{
            required: adminIntl.formatMessage({
              id: "admin.workspace.createProjectModal.localizationStep.countryIsRequired",
            }),
          }}
          render={({ field }) => (
            <Select
              {...field}
              id="create-project-country"
              size="large"
              showSearch
              // Search by the country or language name, not by its code.
              optionFilterProp="label"
              style={{ width: "100%" }}
              placeholder={adminIntl.formatMessage({
                id: "admin.workspace.createProjectModal.localizationStep.selectCountry",
              })}
              options={countryOptions}
              status={errors.country ? "error" : undefined}
              onChange={(value) => {
                field.onChange(value);
                handleCountryChange(value);
              }}
            />
          )}
        />
        {errors.country && <div className={styles.error}>{errors.country.message}</div>}
      </div>

      <div className={styles.formItem}>
        <FieldLabel className={styles.label} htmlFor="create-project-languages" required>
          <FormattedMessage id="admin.workspace.createProjectModal.localizationStep.languages" />
        </FieldLabel>
        <Controller
          name="locales"
          control={control}
          rules={{
            required: adminIntl.formatMessage({
              id: "admin.workspace.createProjectModal.localizationStep.atLeastOneLanguageIsRequired",
            }),
          }}
          render={({ field }) => (
            <Select
              {...field}
              id="create-project-languages"
              ref={selectRef}
              mode="multiple"
              size="large"
              showSearch
              // Search by the country or language name, not by its code.
              optionFilterProp="label"
              style={{ width: "100%" }}
              placeholder={adminIntl.formatMessage({
                id: "admin.workspace.createProjectModal.localizationStep.selectLanguages",
              })}
              options={localeOptions}
              disabled={!country}
              status={errors.locales ? "error" : undefined}
              tagRender={tagRender}
              onChange={(value) => {
                handleChange();
                field.onChange(value);
              }}
            />
          )}
        />
        {errors.locales && <div className={styles.error}>{errors.locales.message}</div>}
        <div className={styles.helper}>
          <FormattedMessage id="admin.workspace.createProjectModal.localizationStep.firstLanguageWillBeTheDefaultDragToReord" />
        </div>
      </div>
    </div>
  );
}
