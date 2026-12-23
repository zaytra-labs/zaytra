/**
 * @e2eScope Organizations
 * @e2e SC-od11
 * @e2e UI-orgd — Delete an organization only after its handle is typed
 * @e2e UI-orgx — Name the consequences of the deletion and accept only the exact handle
 */
"use client";

import { useMemo } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { LuCircleMinus } from "react-icons/lu";
import { InfoNote, Input, Text } from "zaytra/admin";
import { RhfField } from "@/ui-kit/rhf-field";
import type { IDeleteOrganizationModalPayload } from "../../modals";
import { createDeleteOrganizationSchema, type DeleteOrganizationFormValues } from "./schema";

const CONSEQUENCE_IDS = [
  "admin.workspace.deleteOrganizationModal.consequences.cutoff",
  "admin.workspace.deleteOrganizationModal.consequences.recovery",
  "admin.workspace.deleteOrganizationModal.consequences.handle",
] as const;

export const DeleteOrganizationModal = () => {
  const intl = useIntl();
  const { payload } = useModalStackContext();
  const typedPayload = payload as IDeleteOrganizationModalPayload;
  const { organizationName, organizationSlug } = typedPayload;

  const confirmationText = organizationSlug;
  const schema = useMemo(
    () => createDeleteOrganizationSchema(confirmationText),
    [confirmationText],
  );

  const { form, errors, frameProps } = useModalForm<DeleteOrganizationFormValues>({
    schema,
    defaultValues: { confirmation: "" },
    submitKind: "delete",
    trackDirty: false,
    successMessage: "admin.workspace.deleteOrganizationModal.deletionRequested",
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
      <Text>
        <FormattedMessage
          id="admin.workspace.deleteOrganizationModal.intro"
          values={{ name: organizationName, strong: (chunks) => <strong>{chunks}</strong> }}
        />
      </Text>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm text-destructive-emphasis">
        {CONSEQUENCE_IDS.map((id) => (
          <li key={id} className="flex items-center gap-2">
            <LuCircleMinus aria-hidden className="size-4 flex-none" />
            {intl.formatMessage({ id })}
          </li>
        ))}
      </ul>
      <InfoNote>
        <FormattedMessage id="admin.workspace.deleteOrganizationModal.recoveryWindow" />
      </InfoNote>
      <RhfField
        control={form.control}
        name="confirmation"
        label={
          <>
            <FormattedMessage id="admin.workspace.deleteOrganizationModal.type" />{" "}
            <code className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-xs">
              {confirmationText}
            </code>{" "}
            <FormattedMessage id="admin.workspace.deleteOrganizationModal.toConfirm" />
          </>
        }
      >
        {({ field, status }) => (
          <Input
            aria-invalid={
              status === "error" || Boolean(confirmationValue && !isConfirmed) || undefined
            }
            {...field}
            placeholder={confirmationText}
          />
        )}
      </RhfField>
    </ModalFrame>
  );
};
