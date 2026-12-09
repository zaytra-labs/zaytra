"use client";

import { useEffect, useState } from "react";
import { Button, Input, InputNumber, Select, Typography } from "antd";
import { createStyles } from "antd-style";
import type { AdminModalProps } from "zaytra/admin";
import {
  SmtpConfigurationProvider as SmtpConnectionProvider,
  SmtpConfigurationSecurity as SmtpConnectionSecurity,
} from "@/graphql/types";
import { FieldLabel } from "zaytra/admin";
import { InfoNote } from "zaytra/admin";
import { Section } from "zaytra/admin";
import type { SmtpSettings } from "../components/smtp-settings-form";
import { useSmtpConnectionActions } from "../hooks";
import type { CreateSmtpConnectionModalPayload, CreateSmtpConnectionModalResult } from ".";
import { useIntl, FormattedMessage } from "react-intl";

const useStyles = createStyles(({ token }) => ({
  fields: {
    display: "grid",
    gap: `${token.paddingSM}px ${token.padding}px`,
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    [`@media (max-width: ${token.screenSM}px)`]: {
      gridTemplateColumns: "1fr",
    },
  },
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

function createInitialSettings(payload: CreateSmtpConnectionModalPayload): SmtpSettings {
  const preset =
    payload.presets.find(({ provider }) => provider === SmtpConnectionProvider.Sendgrid) ??
    payload.presets[0];

  return {
    displayName: "",
    provider: preset?.provider ?? SmtpConnectionProvider.Custom,
    host: preset?.host ?? "",
    port: preset?.port ?? 587,
    security: preset?.security ?? SmtpConnectionSecurity.Starttls,
    username: preset?.username ?? "",
    password: "",
  };
}

export default function CreateSmtpConnectionModal({
  sdk,
  payload,
}: AdminModalProps<CreateSmtpConnectionModalPayload>) {
  const adminIntl = useIntl();
  const { styles, cx } = useStyles();
  const actions = useSmtpConnectionActions(sdk);
  const [settings, setSettings] = useState(() => createInitialSettings(payload));
  const isDirty = JSON.stringify(settings) !== JSON.stringify(createInitialSettings(payload));
  const canSubmit = Boolean(
    !actions.loading &&
    settings.displayName.trim() &&
    settings.host.trim() &&
    settings.port >= 1 &&
    settings.port <= 65535 &&
    (settings.provider === SmtpConnectionProvider.Custom || settings.username?.trim()) &&
    (!settings.username?.trim() || settings.password?.trim()),
  );

  useEffect(() => {
    sdk.modals.setCurrentDirty(isDirty);
  }, [isDirty, sdk]);

  const update = <TKey extends keyof SmtpSettings>(key: TKey, value: SmtpSettings[TKey]) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const applyProvider = (provider: SmtpConnectionProvider) => {
    const preset = payload.presets.find((candidate) => candidate.provider === provider);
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
    if (!canSubmit) {
      return;
    }

    try {
      const connection = await actions.createConnection({
        ...settings,
        displayName: settings.displayName.trim(),
        host: settings.host.trim(),
        username: settings.username?.trim() || undefined,
        password: settings.password?.trim() || undefined,
      });
      if (!connection) {
        throw new Error(
          adminIntl.formatMessage({ id: "admin.app.zaytra-smtp.errors.connectionNotReturned" }),
        );
      }
      sdk.modals.setCurrentDirty(false);
      sdk.modals.closeCurrent<CreateSmtpConnectionModalResult>({
        connectionId: connection.id,
      });
    } catch (error) {
      sdk.notifications.error(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.createSmtpConnectionModal.unableToAddSmtpConnection",
        }),
        error instanceof Error ? error.message : undefined,
      );
    }
  };

  return (
    <sdk.ui.ModalLayout
      actions={
        <Button
          disabled={!canSubmit}
          loading={actions.loading}
          size="small"
          type="primary"
          onClick={() => void submit()}
        >
          <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.addConnection" />
        </Button>
      }
      title={adminIntl.formatMessage({
        id: "admin.app.zaytra-smtp.createSmtpConnectionModal.addSmtpConnection",
      })}
    >
      <Section
        description={adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.createSmtpConnectionModal.chooseAPresetThenAdjustAnyProviderSpecifi",
        })}
        title={adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.createSmtpConnectionModal.provider",
        })}
      >
        <div className={styles.fields}>
          <div className={cx(styles.field, styles.fieldFull)}>
            <FieldLabel htmlFor="smtp-create-display-name" required>
              <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.connectionName" />
            </FieldLabel>
            <Input
              id="smtp-create-display-name"
              aria-required
              autoFocus
              placeholder={adminIntl.formatMessage({
                id: "admin.app.zaytra-smtp.createSmtpConnectionModal.primaryTransactionalEmail",
              })}
              value={settings.displayName}
              onChange={({ target }) => update("displayName", target.value)}
            />
          </div>
          <div className={cx(styles.field, styles.fieldFull)}>
            <FieldLabel htmlFor="smtp-create-provider" required>
              <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.provider" />
            </FieldLabel>
            <Select
              id="smtp-create-provider"
              aria-required
              options={payload.presets.map((preset) => ({
                label: preset.label,
                value: preset.provider,
              }))}
              value={settings.provider}
              onChange={applyProvider}
            />
          </div>
        </div>
      </Section>

      <Section
        title={adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.createSmtpConnectionModal.smtpServer",
        })}
      >
        <div className={styles.fields}>
          <div className={styles.field}>
            <FieldLabel htmlFor="smtp-create-host" required>
              <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.smtpHost" />
            </FieldLabel>
            <Input
              id="smtp-create-host"
              aria-required
              value={settings.host}
              onChange={({ target }) => update("host", target.value)}
            />
          </div>
          <div className={styles.field}>
            <FieldLabel htmlFor="smtp-create-port" required>
              <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.port" />
            </FieldLabel>
            <InputNumber
              id="smtp-create-port"
              aria-required
              max={65535}
              min={1}
              style={{ width: "100%" }}
              value={settings.port}
              onChange={(value) => update("port", value ?? 587)}
            />
          </div>
          <div className={styles.field}>
            <FieldLabel htmlFor="smtp-create-security" required>
              <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.security" />
            </FieldLabel>
            <Select
              id="smtp-create-security"
              aria-required
              options={[
                {
                  label: adminIntl.formatMessage({
                    id: "admin.app.zaytra-smtp.createSmtpConnectionModal.starttls",
                  }),
                  value: SmtpConnectionSecurity.Starttls,
                },
                {
                  label: adminIntl.formatMessage({
                    id: "admin.app.zaytra-smtp.createSmtpConnectionModal.tls",
                  }),
                  value: SmtpConnectionSecurity.Tls,
                },
                {
                  label: adminIntl.formatMessage({
                    id: "admin.app.zaytra-smtp.createSmtpConnectionModal.none",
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
              htmlFor="smtp-create-username"
              required={settings.provider !== SmtpConnectionProvider.Custom}
            >
              <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.username" />
            </FieldLabel>
            <Input
              id="smtp-create-username"
              aria-required={settings.provider !== SmtpConnectionProvider.Custom}
              autoComplete="username"
              value={settings.username}
              onChange={({ target }) => update("username", target.value)}
            />
          </div>
          <div className={cx(styles.field, styles.fieldFull)}>
            <FieldLabel
              htmlFor="smtp-create-password"
              required={Boolean(settings.username?.trim())}
            >
              {settings.provider === SmtpConnectionProvider.Sendgrid ? (
                <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.apiKey" />
              ) : (
                <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.passwordOrApiKey" />
              )}
            </FieldLabel>
            <Input.Password
              id="smtp-create-password"
              aria-required={Boolean(settings.username?.trim())}
              autoComplete="new-password"
              value={settings.password}
              onChange={({ target }) => update("password", target.value)}
            />
            <Typography.Text className={styles.help}>
              <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.theCredentialIsEncryptedAndIsNeverReturne" />
            </Typography.Text>
          </div>
        </div>
      </Section>
      <InfoNote>
        <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.connectionSettingsCanBeUpdatedAfterTheSmt" />
      </InfoNote>
    </sdk.ui.ModalLayout>
  );
}
