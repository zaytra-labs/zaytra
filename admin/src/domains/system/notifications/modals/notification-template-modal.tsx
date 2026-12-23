/**
 * @e2eScope Notifications
 * @e2e UI-ntpl — Edit a template with validation, preview and variables
 * @e2e UI-ntsm — Edit the SMS text and another language on their own
 * @e2e UI-nter — Keep an invalid template open and ask before unsaved text is lost
 */
"use client";

import { useEffect, useMemo, useState } from "react";
import {
  type ApiNotificationPreview,
  type ApiNotificationTemplateVariable,
  LocaleCode,
  NotificationChannel,
} from "@/graphql/types";
import { CodeEditor } from "@/domains/system/email-templates/components";
import { ModalFrame, useModalStackContext } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { FormField } from "@/ui-kit/form-field";
import { FormStack } from "@/ui-kit/form-stack";
import {
  InfoNote,
  Badge,
  Title,
  Text,
  useToast,
  EmptyState,
  SelectField,
  SkeletonParagraph,
  SegmentedControl,
} from "zaytra/admin";
import {
  useNotificationTemplate,
  useNotificationTemplatePreview,
  useUpdateNotificationTemplate,
} from "../hooks";
import type { NotificationTemplateModalPayload } from "../modals";
import { useIntl, FormattedMessage } from "react-intl";
import { toDraft, type TemplateDraft } from "./template-draft";
import { templateLocaleOptions } from "./template-locale-options";

type EditorMode = "Edit" | "Preview" | "Variables";

const EDITOR_MODES = [
  ["Edit", "admin.system.notifications.notificationTemplateModal.edit"],
  ["Preview", "admin.system.notifications.notificationTemplateModal.preview"],
  ["Variables", "admin.system.notifications.notificationTemplateModal.variables"],
] as const satisfies readonly (readonly [EditorMode, string])[];

const TEMPLATE_CHANNELS = [NotificationChannel.Email, NotificationChannel.Sms] as const;

const styles = {
  settings: "grid grid-cols-2 items-end gap-4 max-[577px]:grid-cols-1",
  bodyHeader: "flex flex-wrap items-center justify-between gap-2",
  editor: "overflow-hidden rounded-md border border-border",
  preview: "flex flex-col gap-3 rounded-lg border border-border p-4",
  previewFrame: "min-h-80 w-full rounded-md border border-border bg-white",
  previewText: "m-0 whitespace-pre-wrap rounded-md border border-border p-4",
  variables: "m-0 flex list-none flex-col gap-2 p-0",
  variable: "flex flex-wrap items-center gap-2",
};

function flattenVariables(
  variables: ApiNotificationTemplateVariable[],
): ApiNotificationTemplateVariable[] {
  return variables.flatMap((variable) => [variable, ...flattenVariables(variable.children ?? [])]);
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
  const localeOptions = useMemo(() => templateLocaleOptions(adminIntl.locale), [adminIntl.locale]);
  const toast = useToast();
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
  const [locale, setLocale] = useState(LocaleCode.En);
  const query = useNotificationTemplate(definitionKey, channel, locale, channels.length === 0);
  const previewQuery = useNotificationTemplatePreview();
  const mutation = useUpdateNotificationTemplate();

  useEffect(() => {
    // An English fallback seeds a new translation. The selected locale is still the save target.
    if (
      query.loading ||
      !query.template ||
      query.template.channel !== channel ||
      (query.template.locale !== locale && query.template.locale !== LocaleCode.En)
    ) {
      return;
    }
    const next = toDraft(query.template, locale);

    setDrafts((current) => (current[channel] ? current : { ...current, [channel]: next }));
    setBaselines((current) => (current[channel] ? current : { ...current, [channel]: next }));
  }, [channel, locale, query.loading, query.template]);

  const dirtyChannels = channels.filter(
    (candidate) => !isSameDraft(drafts[candidate], baselines[candidate]),
  );
  const isDirty = dirtyChannels.length > 0;
  const draft = drafts[channel];

  const updateDraft = (patch: Partial<TemplateDraft>) => {
    previewQuery.reset();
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
    previewQuery.reset();
    setPreview(null);
    if (nextMode !== "Preview" || !draft) {
      return;
    }

    const result = await previewQuery.previewTemplate({
      key: definitionKey,
      channel: NotificationChannel.Email,
      locale,
      subjectTemplate: draft.subject,
      bodyTemplate: draft.body,
      plainTextTemplate: draft.plainText || null,
    });
    if (!result) {
      return;
    }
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

      const saved = toDraft(result.data, locale);
      setDrafts((current) => ({ ...current, [dirtyChannel]: saved }));
      setBaselines((current) => ({ ...current, [dirtyChannel]: saved }));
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
    previewQuery.error?.message;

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
      <FormErrorBanner global={errorMessage ? [errorMessage] : []} />
      {channels.length === 0 ? (
        <EmptyState
          title={
            <FormattedMessage id="admin.system.notifications.notificationTemplateModal.thisNotificationDoesNotHaveAnEditableEmai" />
          }
        />
      ) : (
        <FormStack>
          <div className={styles.settings}>
            <FormField
              label={
                <FormattedMessage id="admin.system.notifications.notificationTemplateModal.language" />
              }
            >
              <SelectField
                aria-label={adminIntl.formatMessage({
                  id: "admin.system.notifications.notificationTemplateModal.language",
                })}
                value={locale}
                showSearch
                options={localeOptions}
                disabled={isDirty || mutation.loading || previewQuery.loading}
                onChange={(value) => {
                  setLocale(value);
                  setMode("Edit");
                  setDrafts({});
                  setBaselines({});
                  setPreview(null);
                  setValidationError(null);
                }}
              />
            </FormField>
            {channels.length > 1 ? (
              <FormField
                group
                label={
                  <FormattedMessage id="admin.system.notifications.notificationTemplateModal.channel" />
                }
              >
                <SegmentedControl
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
                  value={channel}
                />
              </FormField>
            ) : null}
          </div>

          {query.loading && !draft ? (
            <SkeletonParagraph rows={12} />
          ) : channel === NotificationChannel.Sms ? (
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
                height="120px"
                language="handlebars-inline"
                lineNumbers={false}
                minHeight="120px"
                onChange={(body) => updateDraft({ body })}
                value={draft?.body ?? ""}
              />
            </FormField>
          ) : (
            <>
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
              <div className={styles.bodyHeader}>
                <div className="flex items-center gap-2">
                  <Text strong>
                    <FormattedMessage id="admin.system.notifications.notificationTemplateModal.templateBody" />
                  </Text>
                  <Badge variant="secondary">
                    <FormattedMessage id="admin.system.notifications.notificationTemplateModal.htmlHandlebars" />
                  </Badge>
                </div>
                <SegmentedControl
                  aria-label={adminIntl.formatMessage({
                    id: "admin.system.notifications.notificationTemplateModal.templateBody",
                  })}
                  onChange={(nextMode) => void changeMode(nextMode).catch(() => undefined)}
                  options={EDITOR_MODES.map(([value, id]) => ({
                    value,
                    label: adminIntl.formatMessage({ id }),
                  }))}
                  value={mode}
                />
              </div>
              <div data-testid="notification-template-body-editor">
                {mode === "Edit" ? (
                  <div className={styles.editor}>
                    <CodeEditor
                      ariaLabel={adminIntl.formatMessage({
                        id: "admin.system.notifications.notificationTemplateModal.emailTemplateBody",
                      })}
                      bordered={false}
                      dataTestId="notification-template-body-code-editor"
                      height="320px"
                      language="handlebars"
                      onChange={(body) => updateDraft({ body })}
                      value={draft?.body ?? ""}
                    />
                  </div>
                ) : mode === "Preview" ? (
                  previewQuery.loading ? (
                    <SkeletonParagraph rows={12} />
                  ) : preview ? (
                    <div className={styles.preview}>
                      <Title level={5}>{preview.subject}</Title>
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
                    </div>
                  ) : (
                    <EmptyState
                      title={
                        <FormattedMessage id="admin.system.notifications.notificationTemplateModal.previewIsUnavailable" />
                      }
                    />
                  )
                ) : flatVariables.length === 0 ? (
                  <EmptyState
                    title={
                      <FormattedMessage id="admin.system.notifications.notificationTemplateModal.noTemplateVariables" />
                    }
                  />
                ) : (
                  <ul className={styles.variables}>
                    {flatVariables.map((variable) => (
                      <li className={styles.variable} key={variable.path}>
                        <code className="font-mono text-xs">{`{{ ${variable.path} }}`}</code>
                        {variable.required ? (
                          <Badge variant="secondary">
                            <FormattedMessage id="admin.system.notifications.notificationTemplateModal.required" />
                          </Badge>
                        ) : null}
                        <Text tone="secondary">
                          {[variable.type, variable.description].filter(Boolean).join(" · ")}
                        </Text>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </FormStack>
      )}
    </ModalFrame>
  );
}
