"use client";

import { useState } from "react";
import { Button, Input, InputNumber, Select, Typography } from "antd";
import { createStyles } from "antd-style";
import {
  SmtpConfigurationProvider as SmtpConnectionProvider,
  SmtpConfigurationSecurity as SmtpConnectionSecurity,
} from "@/graphql/types";
import { FieldLabel } from "zaytra/admin";
import { FormRow } from "zaytra/admin";
import { Section } from "zaytra/admin";
import type { SmtpProviderPreset } from "../graphql/operation-types";
import { useIntl, FormattedMessage } from "react-intl";

const useStyles = createStyles(({ token }) => ({
  field: {
    display: "flex",
    flexDirection: "column",
    gap: token.paddingXXS,
    minWidth: 0,
  },
  fieldFull: {
    gridColumn: "1 / -1",
  },
  label: {
    color: token.colorTextSecondary,
    fontSize: token.fontSizeSM,
  },
  help: {
    color: token.colorTextTertiary,
    fontSize: token.fontSizeSM,
  },
}));

export interface SmtpSettings {
  displayName: string;
  provider: SmtpConnectionProvider;
  host: string;
  port: number;
  security: SmtpConnectionSecurity;
  username?: string;
  password?: string;
}

interface SmtpSettingsFormProps {
  disabled?: boolean;
  hasStoredPassword: boolean;
  initialValue: SmtpSettings;
  loading: boolean;
  presets: SmtpProviderPreset[];
  submitLabel: string;
  onSubmit: (settings: SmtpSettings) => Promise<boolean>;
}

export function SmtpSettingsForm({
  disabled = false,
  hasStoredPassword,
  initialValue,
  loading,
  presets,
  submitLabel,
  onSubmit,
}: SmtpSettingsFormProps) {
  const adminIntl = useIntl();
  const { styles, cx } = useStyles();
  const [settings, setSettings] = useState(initialValue);
  const [initialSettings, setInitialSettings] = useState(() => JSON.stringify(initialValue));
  const isDirty = JSON.stringify(settings) !== initialSettings;
  const canSubmit = Boolean(
    !disabled &&
    isDirty &&
    settings.displayName.trim() &&
    settings.host.trim() &&
    settings.port >= 1 &&
    settings.port <= 65535 &&
    (settings.provider === SmtpConnectionProvider.Custom || settings.username?.trim()) &&
    (!settings.username?.trim() || hasStoredPassword || settings.password?.trim()),
  );

  const update = <TKey extends keyof SmtpSettings>(key: TKey, value: SmtpSettings[TKey]) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const applyProvider = (provider: SmtpConnectionProvider) => {
    const preset = presets.find((candidate) => candidate.provider === provider);
    setSettings((current) => ({
      ...current,
      provider,
      host: preset?.host ?? "",
      port: preset?.port ?? 587,
      security: preset?.security ?? SmtpConnectionSecurity.Starttls,
      username: preset?.username ?? "",
    }));
  };

  const submit = async () => {
    if (!canSubmit || loading) {
      return;
    }
    const normalizedSettings = {
      ...settings,
      displayName: settings.displayName.trim(),
      host: settings.host.trim(),
      username: settings.username?.trim() || undefined,
      password: settings.password?.trim() || undefined,
    };
    if (await onSubmit(normalizedSettings)) {
      setSettings(normalizedSettings);
      setInitialSettings(JSON.stringify(normalizedSettings));
    }
  };

  return (
    <>
      <Section
        description={adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.smtpSettingsForm.chooseAPresetThenAdjustAnyProviderSpecifi",
        })}
        title={adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.smtpSettingsForm.provider",
        })}
      >
        <FormRow>
          <div className={cx(styles.field, styles.fieldFull)}>
            <FieldLabel htmlFor="smtp-settings-display-name" required>
              <FormattedMessage id="admin.app.zaytra-smtp.smtpSettingsForm.connectionName" />
            </FieldLabel>
            <Input
              id="smtp-settings-display-name"
              aria-required
              disabled={disabled}
              placeholder={adminIntl.formatMessage({
                id: "admin.app.zaytra-smtp.smtpSettingsForm.primaryTransactionalEmail",
              })}
              value={settings.displayName}
              onChange={({ target }) => update("displayName", target.value)}
            />
          </div>
          <div className={cx(styles.field, styles.fieldFull)}>
            <FieldLabel htmlFor="smtp-settings-provider" required>
              <FormattedMessage id="admin.app.zaytra-smtp.smtpSettingsForm.provider" />
            </FieldLabel>
            <Select
              id="smtp-settings-provider"
              aria-required
              disabled={disabled}
              options={presets.map((preset) => ({
                label: preset.label,
                value: preset.provider,
              }))}
              value={settings.provider}
              onChange={applyProvider}
            />
          </div>
        </FormRow>
      </Section>

      <Section
        actions={
          disabled ? null : (
            <Button
              disabled={!canSubmit}
              loading={loading}
              size="small"
              type="primary"
              onClick={() => void submit()}
            >
              {submitLabel}
            </Button>
          )
        }
        title={adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.smtpSettingsForm.smtpServer",
        })}
      >
        <FormRow>
          <div className={styles.field}>
            <FieldLabel htmlFor="smtp-settings-host" required>
              <FormattedMessage id="admin.app.zaytra-smtp.smtpSettingsForm.smtpHost" />
            </FieldLabel>
            <Input
              id="smtp-settings-host"
              aria-required
              disabled={disabled}
              value={settings.host}
              onChange={({ target }) => update("host", target.value)}
            />
          </div>
          <div className={styles.field}>
            <FieldLabel htmlFor="smtp-settings-port" required>
              <FormattedMessage id="admin.app.zaytra-smtp.smtpSettingsForm.port" />
            </FieldLabel>
            <InputNumber
              id="smtp-settings-port"
              aria-required
              disabled={disabled}
              max={65535}
              min={1}
              style={{ width: "100%" }}
              value={settings.port}
              onChange={(value) => update("port", value ?? 587)}
            />
          </div>
          <div className={styles.field}>
            <FieldLabel htmlFor="smtp-settings-security" required>
              <FormattedMessage id="admin.app.zaytra-smtp.smtpSettingsForm.security" />
            </FieldLabel>
            <Select
              id="smtp-settings-security"
              aria-required
              disabled={disabled}
              options={[
                {
                  label: adminIntl.formatMessage({
                    id: "admin.app.zaytra-smtp.smtpSettingsForm.starttls",
                  }),
                  value: SmtpConnectionSecurity.Starttls,
                },
                {
                  label: adminIntl.formatMessage({
                    id: "admin.app.zaytra-smtp.smtpSettingsForm.tls",
                  }),
                  value: SmtpConnectionSecurity.Tls,
                },
                {
                  label: adminIntl.formatMessage({
                    id: "admin.app.zaytra-smtp.smtpSettingsForm.none",
                  }),
                  value: SmtpConnectionSecurity.None,
                },
              ]}
              value={settings.security}
              onChange={(value) => update("security", value)}
            />
          </div>
          <div className={styles.field}>
            <FieldLabel
              htmlFor="smtp-settings-username"
              required={settings.provider !== SmtpConnectionProvider.Custom}
            >
              <FormattedMessage id="admin.app.zaytra-smtp.smtpSettingsForm.username" />
            </FieldLabel>
            <Input
              id="smtp-settings-username"
              aria-required={settings.provider !== SmtpConnectionProvider.Custom}
              autoComplete="username"
              disabled={disabled}
              value={settings.username}
              onChange={({ target }) => update("username", target.value)}
            />
          </div>
          <div className={cx(styles.field, styles.fieldFull)}>
            <FieldLabel
              htmlFor="smtp-settings-password"
              required={Boolean(settings.username?.trim() && !hasStoredPassword)}
            >
              {settings.provider === SmtpConnectionProvider.Sendgrid ? (
                <FormattedMessage id="admin.app.zaytra-smtp.smtpSettingsForm.apiKey" />
              ) : (
                <FormattedMessage id="admin.app.zaytra-smtp.smtpSettingsForm.passwordOrApiKey" />
              )}
            </FieldLabel>
            <Input.Password
              id="smtp-settings-password"
              aria-required={Boolean(settings.username?.trim() && !hasStoredPassword)}
              autoComplete="new-password"
              disabled={disabled}
              value={settings.password}
              onChange={({ target }) => update("password", target.value)}
            />
            <Typography.Text className={styles.help}>
              {hasStoredPassword ? (
                <FormattedMessage id="admin.app.zaytra-smtp.smtpSettingsForm.leaveBlankToKeepTheStoredCredential" />
              ) : (
                <FormattedMessage id="admin.app.zaytra-smtp.smtpSettingsForm.theCredentialIsEncryptedAndIsNeverReturne" />
              )}
            </Typography.Text>
          </div>
        </FormRow>
      </Section>
    </>
  );
}
