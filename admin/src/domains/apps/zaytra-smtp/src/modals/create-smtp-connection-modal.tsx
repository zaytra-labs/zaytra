/**
 * @e2eScope Mailer
 * @e2e UI-smcn — Add an SMTP connection when every required field is filled
 * @e2e UI-smpr — Fill the server from a preset and require every value
 */
"use client";

import { useEffect, useState } from "react";
import type { AdminModalProps } from "zaytra/admin";
import {
  SmtpConfigurationProvider as SmtpConnectionProvider,
  SmtpConfigurationSecurity as SmtpConnectionSecurity,
} from "@/graphql/types";
import { Button, Text } from "zaytra/admin";
import { useIntl, FormattedMessage } from "react-intl";
import { SmtpFields } from "../components/smtp-fields";
import { useSmtpConnectionActions } from "../hooks";
import { isSmtpSettingsComplete, normalizeSmtpSettings, type SmtpSettings } from "../smtp-settings";
import type { CreateSmtpConnectionModalPayload, CreateSmtpConnectionModalResult } from ".";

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
  const actions = useSmtpConnectionActions(sdk);
  const [settings, setSettings] = useState(() => createInitialSettings(payload));
  const isDirty = JSON.stringify(settings) !== JSON.stringify(createInitialSettings(payload));
  const canSubmit = !actions.loading && isSmtpSettingsComplete(settings);

  useEffect(() => {
    sdk.modals.setCurrentDirty(isDirty);
  }, [isDirty, sdk]);

  const submit = async () => {
    if (!canSubmit) {
      return;
    }

    try {
      const connection = await actions.createConnection(normalizeSmtpSettings(settings));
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
      size="sm"
      actions={
        <Button
          size="sm"
          type="button"
          disabled={!canSubmit}
          loading={actions.loading}
          onClick={() => void submit()}
        >
          <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.addConnection" />
        </Button>
      }
      title={adminIntl.formatMessage({
        id: "admin.app.zaytra-smtp.createSmtpConnectionModal.addSmtpConnection",
      })}
    >
      <SmtpFields autoFocus value={settings} onChange={setSettings} presets={payload.presets} />
      <Text tone="secondary">
        <FormattedMessage id="admin.app.zaytra-smtp.createSmtpConnectionModal.connectionSettingsCanBeUpdatedAfterTheSmt" />
      </Text>
    </sdk.ui.ModalLayout>
  );
}
