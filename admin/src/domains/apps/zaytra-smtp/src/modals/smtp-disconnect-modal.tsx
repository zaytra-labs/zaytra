/**
 * @e2eScope Mailer
 * @e2e UI-smdc — Disconnect a connection after the confirmation is typed
 * @e2e UI-smgn — Name the connection in the warning and close it for further use
 */
"use client";

import { useState } from "react";
import type { AdminModalProps } from "zaytra/admin";
import { LuCircleMinus, LuTriangleAlert } from "react-icons/lu";
import { Alert, AlertTitle, Button, Input, Label, Text } from "zaytra/admin";
import { useSmtpConnectionActions } from "../hooks";
import type { SmtpDisconnectModalPayload, SmtpDisconnectModalResult } from ".";
import { useIntl, FormattedMessage } from "react-intl";

export default function SmtpDisconnectModal({
  sdk,
  payload,
}: AdminModalProps<SmtpDisconnectModalPayload>) {
  const adminIntl = useIntl();
  const actions = useSmtpConnectionActions(sdk);
  const [confirmation, setConfirmation] = useState("");
  const confirmationText = payload.displayName;
  const isConfirmed = confirmation === confirmationText;

  const submit = async () => {
    if (!isConfirmed || actions.loading) {
      return;
    }

    try {
      await actions.disconnectConnection(payload.connectionId);
      sdk.modals.closeCurrent<SmtpDisconnectModalResult>({
        connectionId: payload.connectionId,
      });
    } catch (error) {
      sdk.notifications.error(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.smtpDisconnectModal.unableToDisconnectSmtpConnection",
        }),
        error instanceof Error ? error.message : undefined,
      );
    }
  };

  const consequences = [
    adminIntl.formatMessage({
      id: "admin.app.zaytra-smtp.smtpDisconnectModal.consequenceCredential",
    }),
    adminIntl.formatMessage({
      id: "admin.app.zaytra-smtp.smtpDisconnectModal.consequenceDisable",
    }),
    adminIntl.formatMessage({
      id: "admin.app.zaytra-smtp.smtpDisconnectModal.consequenceDelivery",
    }),
  ];

  return (
    <sdk.ui.ModalLayout
      size="sm"
      actions={
        <Button
          variant="destructive"
          size="sm"
          type="button"
          disabled={!isConfirmed}
          loading={actions.loading}
          onClick={() => void submit()}
        >
          <FormattedMessage id="admin.app.zaytra-smtp.smtpDisconnectModal.disconnectConnection" />
        </Button>
      }
      title={adminIntl.formatMessage({
        id: "admin.app.zaytra-smtp.smtpDisconnectModal.disconnectSmtpConnection",
      })}
    >
      <Alert variant="destructive">
        <LuTriangleAlert aria-hidden />
        <AlertTitle>
          <FormattedMessage id="admin.app.zaytra-smtp.smtpDisconnectModal.thisActionIsPermanentAndCannotBeUndone" />
        </AlertTitle>
      </Alert>
      <Text>
        <FormattedMessage id="admin.app.zaytra-smtp.smtpDisconnectModal.disconnecting" />{" "}
        <strong>{payload.displayName}</strong>{" "}
        <FormattedMessage id="admin.app.zaytra-smtp.smtpDisconnectModal.will" />
      </Text>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm text-destructive-emphasis">
        {consequences.map((item) => (
          <li key={item} className="flex items-center gap-2">
            <LuCircleMinus aria-hidden className="size-4 flex-none" />
            {item}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2">
        <Label htmlFor="smtp-disconnect-confirmation">
          <span>
            <FormattedMessage id="admin.app.zaytra-smtp.smtpDisconnectModal.type" />{" "}
            <code className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-xs">
              {confirmationText}
            </code>{" "}
            <FormattedMessage id="admin.app.zaytra-smtp.smtpDisconnectModal.toConfirm" />
          </span>
        </Label>
        <Input
          id="smtp-disconnect-confirmation"
          aria-invalid={Boolean(confirmation && !isConfirmed) || undefined}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              void submit();
            }
          }}
          autoFocus
          placeholder={confirmationText}
          value={confirmation}
          onChange={({ target }) => setConfirmation(target.value)}
        />
      </div>
    </sdk.ui.ModalLayout>
  );
}
