"use client";

import { Segmented, Skeleton, Tag, Typography } from "antd";
import { createStyles } from "antd-style";
import { useEffect, useMemo, useState } from "react";
import {
  type ApiNotificationPreview,
  type ApiNotificationTemplateVariable,
  LocaleCode,
  NotificationChannel,
} from "@/graphql/types";
import { useProject } from "@/domains/workspace";
import { CodeEditor } from "@/domains/system/email-templates/components";
import { ModalFrame, useModalStackContext } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { FormField } from "@/ui-kit/form-field";
import { InfoNote } from "zaytra/admin";
import { Section } from "zaytra/admin";
import { useToast } from "zaytra/admin";
import {
  useNotificationTemplate,
  useNotificationTemplatePreview,
  useUpdateNotificationTemplate,
} from "../hooks";
import type { NotificationTemplateModalPayload } from "../modals";
import { useIntl, FormattedMessage } from "react-intl";
import { EmptyState } from "zaytra/admin";

type EditorMode = "Edit" | "Preview" | "Variables";

interface TemplateDraft {
  subject: string;
  body: string;
  plainText: string;
}

const TEMPLATE_CHANNELS = [NotificationChannel.Email, NotificationChannel.Sms] as const;

const useStyles = createStyles(({ token }) => ({
  form: {
    display: "flex",
    flex: 1,
    flexDirection: "column",
    gap: token.margin,
    minHeight: 0,
  },
  editorSection: {
    display: "flex",
    flex: 1,
    flexDirection: "column",
    minHeight: 420,
  },
  editorSectionBody: {
    display: "flex",
    flex: 1,
    flexDirection: "column",
    minHeight: 0,
    padding: 0,
  },
  languageBadge: {
    margin: 0,
    paddingInline: 13,
    color: token.colorPrimaryText,
    fontSize: 10,
    fontWeight: token.fontWeightStrong,
    lineHeight: "22px",
    background: token.colorPrimaryBg,
    border: 0,
    borderRadius: 12,
  },
  editorBody: {
    flex: 1,
    minHeight: 0,
    background: token.colorBgContainer,
  },
  preview: {
    boxSizing: "border-box",
    display: "flex",
    height: "100%",
    flexDirection: "column",
    gap: 12,
    padding: 16,
  },
  previewFrame: {
    width: "100%",
    flex: 1,
    minHeight: 320,
    background: token.colorBgContainer,
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadius,
  },
  previewText: {
    flex: 1,
    margin: 0,
    padding: 16,
    whiteSpace: "pre-wrap",
    background: token.colorFillQuaternary,
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadius,
  },
  variables: {
    height: "100%",
    overflowY: "auto",
    padding: 16,
  },
  variableRow: {
    display: "grid",
    gridTemplateColumns: "minmax(180px, 0.8fr) 90px minmax(240px, 1.5fr)",
    gap: 12,
    alignItems: "start",
    paddingBlock: 10,
    borderBottom: `1px solid ${token.colorBorderSecondary}`,
  },
  variablePath: {
    fontFamily: token.fontFamilyCode,
    fontSize: 12,
  },
  channelUnavailable: {
    margin: "auto",
  },
}));

function flattenVariables(
  variables: ApiNotificationTemplateVariable[],
): ApiNotificationTemplateVariable[] {
  return variables.flatMap((variable) => [variable, ...flattenVariables(variable.children ?? [])]);
}

function toDraft(
  template: ReturnType<typeof useNotificationTemplate>["template"],
): TemplateDraft | null {
  if (!template) {
    return null;
  }
  return {
    subject: template.subjectTemplate ?? "",
    body: template.bodyTemplate,
    plainText: template.plainTextTemplate ?? "",
  };
}

function isSameDraft(left?: TemplateDraft, right?: TemplateDraft) {
  return (
    left?.subject === right?.subject &&
    left?.body === right?.body &&
    left?.plainText === right?.plainText
  );
}

export function NotificationTemplateModal() {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const toast = useToast();
  const project = useProject();
  const { payload, forcePop } = useModalStackContext();
  const { allowedChannels, definitionKey, onSaved, title, variables } =
    payload as NotificationTemplateModalPayload;
  const channels = useMemo(
    () => TEMPLATE_CHANNELS.filter((channel) => allowedChannels.includes(channel)),
    [allowedChannels],
  );
  const [channel, setChannel] = useState<NotificationChannel>(
    channels[0] ?? NotificationChannel.Email,
  );
  const [mode, setMode] = useState<EditorMode>("Edit");
  const [drafts, setDrafts] = useState<Partial<Record<NotificationChannel, TemplateDraft>>>({});
  const [baselines, setBaselines] = useState<Partial<Record<NotificationChannel, TemplateDraft>>>(
    {},
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ApiNotificationPreview | null>(null);
  const locale = project?.defaultLocale ?? LocaleCode.En;
  const query = useNotificationTemplate(definitionKey, channel, locale, channels.length === 0);
  const previewMutation = useNotificationTemplatePreview();
  const mutation = useUpdateNotificationTemplate();

  useEffect(() => {
    if (!query.template || query.template.channel !== channel || query.template.locale !== locale) {
      return;
    }
    const next = toDraft(query.template);
    if (!next) {
      return;
    }

    setDrafts((current) => (current[channel] ? current : { ...current, [channel]: next }));
    setBaselines((current) => (current[channel] ? current : { ...current, [channel]: next }));
  }, [channel, locale, query.template]);

  const dirtyChannels = channels.filter(
    (candidate) => !isSameDraft(drafts[candidate], baselines[candidate]),
  );
  const isDirty = dirtyChannels.length > 0;
  const draft = drafts[channel];

  const updateDraft = (patch: Partial<TemplateDraft>) => {
    setDrafts((current) => {
      const currentDraft = current[channel];
      if (!currentDraft) {
        return current;
      }
      return {
        ...current,
        [channel]: { ...currentDraft, ...patch },
      };
    });
    setPreview(null);
    setValidationError(null);
  };

  const changeMode = async (nextMode: EditorMode) => {
    setMode(nextMode);
    setValidationError(null);
    previewMutation.reset();
    if (nextMode !== "Preview" || !draft) {
      return;
    }

    const result = await previewMutation.previewTemplate({
      key: definitionKey,
      channel: NotificationChannel.Email,
      locale,
      subjectTemplate: draft.subject,
      bodyTemplate: draft.body,
      plainTextTemplate: draft.plainText || null,
    });
    if (result.userErrors.length > 0) {
      setPreview(null);
      setValidationError(result.userErrors.map((error) => error.message).join(" "));
      return;
    }
    setPreview(result.data);
  };

  const save = async () => {
    setValidationError(null);

    for (const dirtyChannel of dirtyChannels) {
      const candidate = drafts[dirtyChannel];
      if (!candidate) {
        continue;
      }
      if (!candidate.body.trim()) {
        setChannel(dirtyChannel);
        setMode("Edit");
        setValidationError(
          adminIntl.formatMessage({
            id:
              dirtyChannel === NotificationChannel.Sms
                ? "admin.system.notifications.notificationTemplateModal.messageRequired"
                : "admin.system.notifications.notificationTemplateModal.bodyRequired",
          }),
        );
        return;
      }
      if (dirtyChannel === NotificationChannel.Email && !candidate.subject.trim()) {
        setChannel(dirtyChannel);
        setMode("Edit");
        setValidationError(
          adminIntl.formatMessage({
            id: "admin.system.notifications.notificationTemplateModal.subjectRequired",
          }),
        );
        return;
      }

      const result = await mutation.updateTemplate({
        key: definitionKey,
        channel: dirtyChannel,
        locale,
        subjectTemplate: dirtyChannel === NotificationChannel.Email ? candidate.subject : null,
        bodyTemplate: candidate.body,
        plainTextTemplate:
          dirtyChannel === NotificationChannel.Email ? candidate.plainText || null : null,
      });

      if (!result.data || result.userErrors.length > 0) {
        setChannel(dirtyChannel);
        setValidationError(
          result.userErrors.map((error) => error.message).join(" ") ||
            adminIntl.formatMessage({
              id: "admin.system.notifications.notificationTemplateModal.saveFailed",
            }),
        );
        return;
      }

      const saved = toDraft(result.data);
      if (saved) {
        setDrafts((current) => ({ ...current, [dirtyChannel]: saved }));
        setBaselines((current) => ({ ...current, [dirtyChannel]: saved }));
      }
    }

    await onSaved?.();
    toast.success(
      "admin.system.notifications.notificationTemplateModal.notificationTemplateUpdated",
    );
    forcePop();
  };

  const flatVariables = useMemo(() => flattenVariables(variables), [variables]);
  const channelItems = channels.map((candidate) => ({
    value: candidate,
    label: adminIntl.formatMessage({
      id:
        candidate === NotificationChannel.Email
          ? "admin.system.notifications.notificationTemplateModal.channelEmail"
          : "admin.system.notifications.notificationTemplateModal.channelSms",
    }),
  }));
  const errorMessage =
    validationError ??
    query.error?.message ??
    mutation.error?.message ??
    previewMutation.error?.message;

  return (
    <ModalFrame
      title={title}
      dirty={isDirty}
      saving={mutation.loading}
      submit={{
        kind: "save",
        disabled: !isDirty,
        onClick: () => void save().catch(() => undefined),
      }}
    >
      <div className={styles.form}>
        <FormErrorBanner global={errorMessage ? [errorMessage] : []} />
        {channels.length === 0 ? (
          <EmptyState
            className={styles.channelUnavailable}
            title={
              <FormattedMessage id="admin.system.notifications.notificationTemplateModal.thisNotificationDoesNotHaveAnEditableEmai" />
            }
          />
        ) : (
          <>
            <Section
              extra={
                channels.length > 1 ? (
                  <Segmented<NotificationChannel>
                    aria-label={adminIntl.formatMessage({
                      id: "admin.system.notifications.notificationTemplateModal.channel",
                    })}
                    onChange={(nextChannel) => {
                      setChannel(nextChannel);
                      setMode("Edit");
                      setPreview(null);
                      setValidationError(null);
                    }}
                    options={channelItems}
                    size="small"
                    value={channel}
                  />
                ) : undefined
              }
              title={adminIntl.formatMessage({
                id: "admin.system.notifications.notificationTemplateModal.channel",
              })}
            >
              <div>
                {query.loading && !draft ? (
                  <Skeleton.Input active block />
                ) : channel === NotificationChannel.Email ? (
                  <FormField
                    label={
                      <FormattedMessage id="admin.system.notifications.notificationTemplateModal.subject" />
                    }
                    required
                  >
                    <CodeEditor
                      ariaLabel={adminIntl.formatMessage({
                        id: "admin.system.notifications.notificationTemplateModal.emailSubject",
                      })}
                      fontSize={13}
                      height="34px"
                      language="handlebars-inline"
                      lineNumbers={false}
                      minHeight="34px"
                      onChange={(subject) => updateDraft({ subject })}
                      singleLine
                      value={draft?.subject ?? ""}
                      wordWrap={false}
                    />
                  </FormField>
                ) : (
                  <FormField
                    help={
                      <FormattedMessage id="admin.system.notifications.notificationTemplateModal.messagesLongerThan160Gsm7CharactersAreSe" />
                    }
                    label={
                      <FormattedMessage id="admin.system.notifications.notificationTemplateModal.message" />
                    }
                    required
                  >
                    <CodeEditor
                      ariaLabel={adminIntl.formatMessage({
                        id: "admin.system.notifications.notificationTemplateModal.smsMessage",
                      })}
                      fontSize={13}
                      height="80px"
                      language="handlebars-inline"
                      lineNumbers={false}
                      minHeight="80px"
                      onChange={(body) => updateDraft({ body })}
                      value={draft?.body ?? ""}
                    />
                  </FormField>
                )}
              </div>
            </Section>

            {channel === NotificationChannel.Email ? (
              <Section
                flush
                className={styles.editorSection}
                bodyClassName={styles.editorSectionBody}
                actions={
                  <Tag variant="outlined" className={styles.languageBadge}>
                    <FormattedMessage id="admin.system.notifications.notificationTemplateModal.htmlHandlebars" />
                  </Tag>
                }
                title={adminIntl.formatMessage({
                  id: "admin.system.notifications.notificationTemplateModal.templateBody",
                })}
                extra={
                  <Segmented<EditorMode>
                    onChange={(nextMode) => void changeMode(nextMode).catch(() => undefined)}
                    options={[
                      {
                        label: adminIntl.formatMessage({
                          id: "admin.system.notifications.notificationTemplateModal.edit",
                        }),
                        value: "Edit",
                      },
                      {
                        label: adminIntl.formatMessage({
                          id: "admin.system.notifications.notificationTemplateModal.preview",
                        }),
                        value: "Preview",
                      },
                      {
                        label: adminIntl.formatMessage({
                          id: "admin.system.notifications.notificationTemplateModal.variables",
                        }),
                        value: "Variables",
                      },
                    ]}
                    size="small"
                    value={mode}
                  />
                }
              >
                <div className={styles.editorBody} data-testid="notification-template-body-editor">
                  {query.loading && !draft ? (
                    <Skeleton active paragraph={{ rows: 12 }} />
                  ) : mode === "Edit" ? (
                    <FormField required>
                      <CodeEditor
                        ariaLabel={adminIntl.formatMessage({
                          id: "admin.system.notifications.notificationTemplateModal.emailTemplateBody",
                        })}
                        bordered={false}
                        dataTestId="notification-template-body-code-editor"
                        language="handlebars"
                        onChange={(body) => updateDraft({ body })}
                        theme="light"
                        value={draft?.body ?? ""}
                      />
                    </FormField>
                  ) : mode === "Preview" ? (
                    <div className={styles.preview}>
                      {previewMutation.loading ? (
                        <Skeleton active paragraph={{ rows: 12 }} />
                      ) : preview ? (
                        <>
                          <Typography.Title level={5}>{preview.subject}</Typography.Title>
                          {preview.warnings.length > 0 ? (
                            <InfoNote>{preview.warnings.join(" ")}</InfoNote>
                          ) : null}
                          {preview.html ? (
                            <iframe
                              className={styles.previewFrame}
                              sandbox=""
                              srcDoc={preview.html}
                              title={adminIntl.formatMessage({
                                id: "admin.system.notifications.notificationTemplateModal.notificationTemplatePreview",
                              })}
                            />
                          ) : (
                            <pre className={styles.previewText}>{preview.text}</pre>
                          )}
                        </>
                      ) : (
                        <EmptyState
                          title={
                            <FormattedMessage id="admin.system.notifications.notificationTemplateModal.previewIsUnavailable" />
                          }
                        />
                      )}
                    </div>
                  ) : (
                    <div className={styles.variables}>
                      {flatVariables.length === 0 ? (
                        <EmptyState
                          title={
                            <FormattedMessage id="admin.system.notifications.notificationTemplateModal.noTemplateVariables" />
                          }
                        />
                      ) : (
                        flatVariables.map((variable) => (
                          <div className={styles.variableRow} key={variable.path}>
                            <Typography.Text
                              className={styles.variablePath}
                              copyable={{
                                text: adminIntl.formatMessage(
                                  {
                                    id: "admin.system.notifications.notificationTemplateModal.value0",
                                  },
                                  { value0: variable.path },
                                ),
                              }}
                            >
                              {
                                <FormattedMessage
                                  id="admin.system.notifications.notificationTemplateModal.value0"
                                  values={{ value0: variable.path }}
                                />
                              }
                            </Typography.Text>
                            <Tag variant="outlined">
                              {variable.type}
                              {variable.required ? (
                                <FormattedMessage id="admin.system.notifications.notificationTemplateModal.required" />
                              ) : (
                                ""
                              )}
                            </Tag>
                            <Typography.Text type="secondary">
                              {variable.description}
                            </Typography.Text>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </Section>
            ) : null}
          </>
        )}
      </div>
    </ModalFrame>
  );
}
