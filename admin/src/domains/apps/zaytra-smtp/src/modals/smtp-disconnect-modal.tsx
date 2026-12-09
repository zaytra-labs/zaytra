"use client";

import { useState } from "react";
import { Button, Input, List, Typography } from "antd";
import { createStyles } from "antd-style";
import type { AdminModalProps } from "zaytra/admin";
import { InfoNote } from "zaytra/admin";
import { Section } from "zaytra/admin";
import { useSmtpConnectionActions } from "../hooks";
import type { SmtpDisconnectModalPayload, SmtpDisconnectModalResult } from ".";
import { useIntl, FormattedMessage } from "react-intl";

const useStyles = createStyles(({ token }) => ({
  notice: {
    marginBottom: token.margin,
  },
  warningList: {
    marginBottom: token.marginMD,
  },
  label: {
    display: "block",
    fontWeight: 500,
    marginBottom: token.marginXS,
  },
  confirmText: {
    backgroundColor: token.colorBgLayout,
    borderRadius: token.borderRadiusSM,
    fontFamily: "monospace",
    padding: "2px 6px",
  },
}));

export default function SmtpDisconnectModal({
  sdk,
  payload,
}: AdminModalProps<SmtpDisconnectModalPayload>) {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const actions = useSmtpConnectionActions(sdk);
  const [confirmation, setConfirmation] = useState("");
  const confirmationText = `disconnect ${payload.displayName}`;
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
      actions={
        <Button
          danger
          disabled={!isConfirmed}
          loading={actions.loading}
          size="small"
          type="primary"
          onClick={() => void submit()}
        >
          <FormattedMessage id="admin.app.zaytra-smtp.smtpDisconnectModal.disconnectConnection" />
        </Button>
      }
      title={adminIntl.formatMessage({
        id: "admin.app.zaytra-smtp.smtpDisconnectModal.disconnectSmtpConnection",
      })}
    >
      <Section>
        <InfoNote className={styles.notice}>
          <FormattedMessage id="admin.app.zaytra-smtp.smtpDisconnectModal.thisActionIsPermanentAndCannotBeUndone" />
        </InfoNote>

        <Typography.Paragraph>
          <FormattedMessage id="admin.app.zaytra-smtp.smtpDisconnectModal.disconnecting" />{" "}
          <strong>&quot;{payload.displayName}&quot;</strong>{" "}
          <FormattedMessage id="admin.app.zaytra-smtp.smtpDisconnectModal.will" />
        </Typography.Paragraph>

        <List
          className={styles.warningList}
          dataSource={consequences}
          size="small"
          renderItem={(item) => (
            <List.Item>
              <Typography.Text type="danger">• {item}</Typography.Text>
            </List.Item>
          )}
        />

        <Typography.Text className={styles.label}>
          <FormattedMessage id="admin.app.zaytra-smtp.smtpDisconnectModal.type" />{" "}
          <span className={styles.confirmText}>{confirmationText}</span>{" "}
          <FormattedMessage id="admin.app.zaytra-smtp.smtpDisconnectModal.toConfirm" />
        </Typography.Text>
        <Input
          autoFocus
          placeholder={confirmationText}
          status={confirmation && !isConfirmed ? "error" : undefined}
          value={confirmation}
          onChange={({ target }) => setConfirmation(target.value)}
          onPressEnter={() => void submit()}
        />
      </Section>
    </sdk.ui.ModalLayout>
  );
}
