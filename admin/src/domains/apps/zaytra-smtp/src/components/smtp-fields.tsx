"use client";

import type { ReactNode } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import {
  SmtpConfigurationProvider as SmtpConnectionProvider,
  SmtpConfigurationSecurity as SmtpConnectionSecurity,
} from "@/graphql/types";
import {
  FieldLabel,
  FormRow,
  Input,
  NumberInput,
  PasswordInput,
  Section,
  SelectField,
  Text,
} from "zaytra/admin";
import type { SmtpProviderPreset } from "../graphql/operation-types";
import { applySmtpPreset, type SmtpSettings } from "../smtp-settings";

interface SmtpFieldsProps {
  value: SmtpSettings;
  onChange: (value: SmtpSettings) => void;
  presets: readonly SmtpProviderPreset[];
  disabled?: boolean;
  /** The server keeps a credential: an empty field leaves it unchanged */
  hasStoredPassword?: boolean;
  autoFocus?: boolean;
}

const SECURITY_LABELS = [
  [SmtpConnectionSecurity.Starttls, "admin.app.zaytra-smtp.smtpFields.starttls"],
  [SmtpConnectionSecurity.Tls, "admin.app.zaytra-smtp.smtpFields.tls"],
  [SmtpConnectionSecurity.None, "admin.app.zaytra-smtp.smtpFields.none"],
] as const;

function Field({
  id,
  label,
  required = false,
  help,
  children,
}: {
  id: string;
  label: ReactNode;
  required?: boolean;
  help?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <FieldLabel htmlFor={id} required={required}>
        {label}
      </FieldLabel>
      {children}
      {help ? <Text tone="secondary">{help}</Text> : null}
    </div>
  );
}

/** Fields of an SMTP connection, shared by the create modal and the connection page. */
export function SmtpFields({
  value,
  onChange,
  presets,
  disabled = false,
  hasStoredPassword = false,
  autoFocus = false,
}: SmtpFieldsProps) {
  const intl = useIntl();
  const usernameRequired = value.provider !== SmtpConnectionProvider.Custom;
  const passwordRequired = Boolean(value.username?.trim()) && !hasStoredPassword;
  const update = (patch: Partial<SmtpSettings>) => onChange({ ...value, ...patch });

  return (
    <div className="flex flex-col gap-4">
      <Field
        id="smtp-display-name"
        required
        label={<FormattedMessage id="admin.app.zaytra-smtp.smtpFields.connectionName" />}
      >
        <Input
          id="smtp-display-name"
          aria-required
          autoFocus={autoFocus}
          disabled={disabled}
          placeholder={intl.formatMessage({
            id: "admin.app.zaytra-smtp.smtpFields.primaryTransactionalEmail",
          })}
          value={value.displayName}
          onChange={({ target }) => update({ displayName: target.value })}
        />
      </Field>
      <Field
        id="smtp-provider"
        label={<FormattedMessage id="admin.app.zaytra-smtp.smtpFields.provider" />}
        help={<FormattedMessage id="admin.app.zaytra-smtp.smtpFields.providerHint" />}
      >
        <SelectField
          id="smtp-provider"
          disabled={disabled}
          options={presets.map((preset) => ({ label: preset.label, value: preset.provider }))}
          value={value.provider}
          onChange={(provider) => onChange(applySmtpPreset(value, presets, provider))}
        />
      </Field>

      <Section
        variant="group"
        title={<FormattedMessage id="admin.app.zaytra-smtp.smtpFields.smtpServer" />}
        bodyClassName="flex flex-col gap-4"
      >
        <Field
          id="smtp-host"
          required
          label={<FormattedMessage id="admin.app.zaytra-smtp.smtpFields.smtpHost" />}
        >
          <Input
            id="smtp-host"
            aria-required
            disabled={disabled}
            value={value.host}
            onChange={({ target }) => update({ host: target.value })}
          />
        </Field>
        <FormRow>
          <Field
            id="smtp-port"
            required
            label={<FormattedMessage id="admin.app.zaytra-smtp.smtpFields.port" />}
          >
            <NumberInput
              id="smtp-port"
              aria-required
              disabled={disabled}
              max={65535}
              min={1}
              className="w-full"
              value={value.port}
              onChange={(port) => update({ port: port ?? 587 })}
            />
          </Field>
          <Field
            id="smtp-security"
            label={<FormattedMessage id="admin.app.zaytra-smtp.smtpFields.security" />}
          >
            <SelectField
              id="smtp-security"
              disabled={disabled}
              options={SECURITY_LABELS.map(([security, id]) => ({
                label: intl.formatMessage({ id }),
                value: security,
              }))}
              value={value.security}
              onChange={(security) => update({ security })}
            />
          </Field>
        </FormRow>
        <Field
          id="smtp-username"
          required={usernameRequired}
          label={<FormattedMessage id="admin.app.zaytra-smtp.smtpFields.username" />}
        >
          <Input
            id="smtp-username"
            aria-required={usernameRequired}
            autoComplete="username"
            disabled={disabled}
            value={value.username}
            onChange={({ target }) => update({ username: target.value })}
          />
        </Field>
        <Field
          id="smtp-password"
          required={passwordRequired}
          label={
            <FormattedMessage
              id={
                value.provider === SmtpConnectionProvider.Sendgrid
                  ? "admin.app.zaytra-smtp.smtpFields.apiKey"
                  : "admin.app.zaytra-smtp.smtpFields.passwordOrApiKey"
              }
            />
          }
          help={
            <FormattedMessage
              id={
                hasStoredPassword
                  ? "admin.app.zaytra-smtp.smtpFields.storedCredentialHint"
                  : "admin.app.zaytra-smtp.smtpFields.credentialHint"
              }
            />
          }
        >
          <PasswordInput
            id="smtp-password"
            aria-required={passwordRequired}
            autoComplete="new-password"
            disabled={disabled}
            value={value.password}
            onChange={({ target }) => update({ password: target.value })}
          />
        </Field>
      </Section>
    </div>
  );
}
