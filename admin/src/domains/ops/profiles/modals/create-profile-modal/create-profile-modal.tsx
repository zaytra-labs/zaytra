"use client";

import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { useIntl } from "react-intl";
import { Input } from "zaytra/admin";
import { ModalDialog, useModalForm } from "@/layouts/modals";
import { RhfField } from "@/ui-kit/rhf-field";
import { OpsErrorState } from "../../../shared/components/ops-error";
import { termInput } from "../../../shared/terms";
import { useEntitlementProfiles, useLimitCatalog, useSaveProfile } from "../../hooks";
import { createProfileSchema, type CreateProfileFormValues } from "./schema";

const messages = {
  title: { id: "admin.ops.createProfile.title", defaultMessage: "New technical profile" },
  text: {
    id: "admin.ops.createProfile.text",
    defaultMessage:
      "The profile starts as a draft with the default terms of the catalog. Publish it to assign it.",
  },
  code: { id: "admin.ops.createProfile.code", defaultMessage: "Code" },
  codeHint: {
    id: "admin.ops.createProfile.codeHint",
    defaultMessage: "Lowercase letters, digits, hyphens and underscores. It cannot be changed.",
  },
  codeInvalid: {
    id: "admin.ops.createProfile.codeInvalid",
    defaultMessage: "Start with a letter; use lowercase letters, digits, - and _",
  },
  codeTaken: { id: "admin.ops.createProfile.codeTaken", defaultMessage: "This code is in use" },
  create: { id: "admin.ops.createProfile.create", defaultMessage: "Create draft" },
  created: { id: "admin.ops.createProfile.created", defaultMessage: "Draft created" },
};

export const CreateProfileModal = () => {
  const intl = useIntl();
  const router = useRouter();
  const catalog = useLimitCatalog();
  const saved = useEntitlementProfiles();
  const failed = [catalog, saved].filter((query) => query.error);
  const { saveProfile } = useSaveProfile();
  const schema = useMemo(
    () => createProfileSchema(saved.profiles.map((profile) => profile.code)),
    [saved.profiles],
  );
  const { form, errors, submit } = useModalForm<CreateProfileFormValues>({
    schema,
    defaultValues: { code: "" },
    onSubmit: ({ code }) =>
      saveProfile(
        code,
        catalog.tenantLimits.flatMap((limit) =>
          limit.defaultTerm ? [termInput(limit, limit.defaultTerm)] : [],
        ),
      ),
    onSuccess: ({ code }) => router.push("/profiles/" + encodeURIComponent(code)),
    successMessage: messages.created.id,
  });
  return (
    <ModalDialog
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.text)}
      // A draft needs the catalog defaults, otherwise the profile would start with no terms, and the
      // saved profiles, otherwise a code in use would replace the draft of its profile.
      submit={{
        label: intl.formatMessage(messages.create),
        onClick: submit,
        disabled: catalog.loading || saved.loading || failed.length > 0,
      }}
      errors={errors}
    >
      {failed.length ? (
        <OpsErrorState
          error={failed[0].error}
          onRetry={() => failed.forEach((query) => void query.refetch())}
        />
      ) : null}
      <RhfField
        control={form.control}
        name="code"
        required
        label={intl.formatMessage(messages.code)}
        help={intl.formatMessage(messages.codeHint)}
      >
        {({ field, status }) => (
          <Input
            {...field}
            autoFocus
            className="font-mono"
            aria-invalid={status === "error" || undefined}
            onChange={(event) => field.onChange(event.target.value.toLowerCase())}
          />
        )}
      </RhfField>
    </ModalDialog>
  );
};
