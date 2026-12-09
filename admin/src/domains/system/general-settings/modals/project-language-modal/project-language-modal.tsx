"use client";

import { useMemo, useState } from "react";
import { useWatch } from "react-hook-form";
import { Input } from "antd";
import { createStyles } from "antd-style";
import { LuSearch } from "react-icons/lu";
import { useIntl } from "react-intl";
import { z } from "zod";
import { shopLocales } from "@/defs/localization";
import type { LocaleCode } from "@/graphql/types";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { ChoiceField } from "@/ui-kit/choice-field";
import { EmptyState } from "zaytra/admin";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { InfoNote } from "zaytra/admin";
import { RhfField } from "@/ui-kit/rhf-field";
import { Section } from "zaytra/admin";
import { useLanguageSettingsMutations } from "../../hooks";
import type { AddProjectLanguageModalPayload } from "../../modals";

interface LanguageFormValues {
  code: string;
}

const languageSchema = z.object({ code: z.string().min(1) });

const useStyles = createStyles(({ token }) => ({
  list: {
    maxHeight: 364,
    marginTop: token.marginXS,
    overflowY: "auto",
  },
}));

export const ProjectLanguageModal = () => {
  const intl = useIntl();
  const { styles } = useStyles();
  const { payload } = useModalStackContext();
  const typedPayload = payload as AddProjectLanguageModalPayload;
  const mutations = useLanguageSettingsMutations();
  const [query, setQuery] = useState("");
  const configured = useMemo(
    () => new Set(typedPayload.project.languageSettings.map(({ code }) => code)),
    [typedPayload.project.languageSettings],
  );
  const languages = useMemo(
    () =>
      shopLocales
        .map(({ name, value }) => ({ name, code: value as LocaleCode }))
        .filter(({ code }) => !configured.has(code))
        .filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase())),
    [configured, query],
  );

  const { form, errors, frameProps } = useModalForm<LanguageFormValues>({
    schema: languageSchema,
    defaultValues: { code: "" },
    submitKind: "create",
    successMessage: {
      id: "admin.system.generalSettings.projectLanguageModal.addedAsDraft",
      values: ({ code }) => ({
        name: shopLocales.find(({ value }) => value === code)?.name ?? code,
      }),
    },
    onSubmit: async ({ code }) => {
      const result = await mutations.createLanguage(typedPayload.project.id, code as LocaleCode);
      if (result.userErrors.length > 0) {
        return { userErrors: result.userErrors };
      }
      if (!result.locale) {
        throw new Error(
          mutations.error?.message ||
            intl.formatMessage({
              id: "admin.system.generalSettings.projectLanguageModal.addFailed",
            }),
        );
      }
      await typedPayload.onSaved?.();
    },
  });
  const selected = useWatch({ control: form.control, name: "code" });

  return (
    <ModalFrame
      title={intl.formatMessage({
        id: "admin.system.generalSettings.projectLanguageModal.addLanguage",
      })}
      submit={{ ...frameProps.submit, disabled: !selected }}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      <Section
        title={intl.formatMessage({
          id: "admin.system.generalSettings.projectLanguageModal.languageDetails",
        })}
        description={intl.formatMessage({
          id: "admin.system.generalSettings.projectLanguageModal.chooseALanguageReviewItsLocaleAndDecideW",
        })}
      >
        <Input
          allowClear
          onChange={(event) => setQuery(event.target.value)}
          placeholder={intl.formatMessage({
            id: "admin.system.generalSettings.projectLanguageModal.searchLanguages",
          })}
          aria-label={intl.formatMessage({
            id: "admin.system.generalSettings.projectLanguageModal.searchLanguages",
          })}
          prefix={<LuSearch />}
          value={query}
        />
        <div className={styles.list}>
          {languages.length === 0 ? (
            <EmptyState
              live
              title={intl.formatMessage({
                id: "admin.system.generalSettings.projectLanguageModal.noLanguagesFound",
              })}
            />
          ) : (
            <RhfField control={form.control} name="code">
              {({ field }) => (
                <ChoiceField<string>
                  variant="list"
                  value={field.value || undefined}
                  onChange={field.onChange}
                  ariaLabel={intl.formatMessage({
                    id: "admin.system.generalSettings.projectLanguageModal.availableLanguages",
                  })}
                  options={languages.map(({ code, name }) => ({ value: code, label: name }))}
                />
              )}
            </RhfField>
          )}
        </div>
      </Section>
      <InfoNote>
        {intl.formatMessage({
          id: "admin.system.generalSettings.projectLanguageModal.contentCanBeTranslatedBeforeTheLanguageBe",
        })}
      </InfoNote>
    </ModalFrame>
  );
};
