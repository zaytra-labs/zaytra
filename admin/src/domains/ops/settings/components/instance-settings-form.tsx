/**
 * @e2eScope Ops settings
 * @e2e SC-f8op
 * @e2e SC-f8ui
 * @e2e UI-oset — Validate, discard and save the installation settings
 * @e2e UI-omfa — Require two-factor authentication and enroll at the next sign-in
 * @e2e UI-oisv — Refuse settings that lock users out or contradict each other
 * @e2e UI-oist — Tell whether every runtime uses the saved settings
 */
"use client";

import { useMemo } from "react";
import { useIntl } from "react-intl";
import { Input, Section, SelectField } from "zaytra/admin";
import type { OpsInstanceSettingsInput, RegistrationPolicy } from "@/graphql/ops-types";
import { CheckboxCard } from "@/ui-kit/checkbox-card";
import { ChoiceField } from "@/ui-kit/choice-field";
import { FormStack } from "@/ui-kit/form-stack";
import { RhfField } from "@/ui-kit/rhf-field";
import { useServerForm } from "@/ui-kit/server-form";
import { useUpdateInstanceSettings } from "../hooks";
import {
  instanceSettingsSchema,
  type InstanceSettingsFormValues,
} from "./instance-settings-schema";
import { SettingsActions, SettingsForm } from "./settings-form";

const messages = {
  general: { id: "admin.ops.instanceSettings.general", defaultMessage: "General" },
  generalText: {
    id: "admin.ops.instanceSettings.generalText",
    defaultMessage: "How this installation names itself to tenants and in system email.",
  },
  name: { id: "admin.ops.instanceSettings.name", defaultMessage: "Installation name" },
  nameRequired: { id: "admin.ops.instanceSettings.nameRequired", defaultMessage: "Enter a name" },
  nameTooLong: {
    id: "admin.ops.instanceSettings.nameTooLong",
    defaultMessage: "Use one line of at most 100 characters",
  },
  locale: {
    id: "admin.ops.instanceSettings.locale",
    defaultMessage: "Default locale for new organizations",
  },
  english: { id: "admin.ops.instanceSettings.english", defaultMessage: "English (en)" },
  german: { id: "admin.ops.instanceSettings.german", defaultMessage: "German (de)" },
  signIn: { id: "admin.ops.instanceSettings.signIn", defaultMessage: "Sign-in" },
  signInText: {
    id: "admin.ops.instanceSettings.signInText",
    defaultMessage: "Applies to the Admin and to Ops. End users of Apps follow each App.",
  },
  signInRequired: {
    id: "admin.ops.instanceSettings.signInRequired",
    defaultMessage: "Keep email and password or email code on",
  },
  mfa: { id: "admin.ops.instanceSettings.mfa", defaultMessage: "Require MFA for Admin and Ops" },
  mfaText: {
    id: "admin.ops.instanceSettings.mfaText",
    defaultMessage:
      "Everyone signing in to Admin or Ops must use a password and an authenticator app or backup code. Email codes and social sign-in pause. Sessions without MFA end when the policy takes effect.",
  },
  passwordRequired: {
    id: "admin.ops.instanceSettings.passwordRequired",
    defaultMessage: "MFA requires password sign-in",
  },
  password: { id: "admin.ops.instanceSettings.password", defaultMessage: "Email and password" },
  passwordText: {
    id: "admin.ops.instanceSettings.passwordText",
    defaultMessage: "Sign in with an email address and a password.",
  },
  otp: { id: "admin.ops.instanceSettings.otp", defaultMessage: "Email one-time code" },
  otpText: {
    id: "admin.ops.instanceSettings.otpText",
    defaultMessage: "A code is sent to the email address.",
  },
  social: { id: "admin.ops.instanceSettings.social", defaultMessage: "Social sign-in" },
  socialText: {
    id: "admin.ops.instanceSettings.socialText",
    defaultMessage: "Providers configured for the platform realm.",
  },
  session: { id: "admin.ops.instanceSettings.session", defaultMessage: "Session lifetime" },
  refresh: { id: "admin.ops.instanceSettings.refresh", defaultMessage: "Refresh lifetime" },
  days: {
    id: "admin.ops.instanceSettings.days",
    defaultMessage: "{count, plural, one {# day} other {# days}}",
  },
  refreshTooLong: {
    id: "admin.ops.instanceSettings.refreshTooLong",
    defaultMessage: "The refresh lifetime cannot exceed the session lifetime",
  },
  registration: {
    id: "admin.ops.instanceSettings.registration",
    defaultMessage: "Organization registration",
  },
  registrationText: {
    id: "admin.ops.instanceSettings.registrationText",
    defaultMessage: "Who can create an organization.",
  },
  open: { id: "admin.ops.instanceSettings.open", defaultMessage: "Open" },
  openText: {
    id: "admin.ops.instanceSettings.openText",
    defaultMessage: "Anyone with a verified account.",
  },
  inviteOnly: { id: "admin.ops.instanceSettings.inviteOnly", defaultMessage: "Invite only" },
  inviteOnlyText: {
    id: "admin.ops.instanceSettings.inviteOnlyText",
    defaultMessage: "Only people an operator invited as owner.",
  },
  closed: { id: "admin.ops.instanceSettings.closed", defaultMessage: "Closed" },
  closedText: {
    id: "admin.ops.instanceSettings.closedText",
    defaultMessage: "Nobody, including invitations.",
  },
  save: { id: "admin.ops.instanceSettings.save", defaultMessage: "Save settings" },
  saved: {
    id: "admin.ops.instanceSettings.saved",
    defaultMessage: "Settings saved; runtimes are applying them",
  },
};

const DAY = 86400;
/** Lifetimes Operations accepts are from one day to 30 days. */
const LIFETIMES = [1, 3, 7, 14, 30].map((days) => days * DAY);

const SIGN_IN_METHODS = [
  { name: "passwordSignIn", title: messages.password, text: messages.passwordText },
  { name: "emailOtpSignIn", title: messages.otp, text: messages.otpText },
  { name: "socialSignIn", title: messages.social, text: messages.socialText },
] as const;

const REGISTRATION = [
  { value: "OPEN", label: messages.open, text: messages.openText },
  { value: "INVITE_ONLY", label: messages.inviteOnly, text: messages.inviteOnlyText },
  { value: "CLOSED", label: messages.closed, text: messages.closedText },
] as const;

/** Name, sign-in methods and registration of the installation, saved together. */
export function InstanceSettingsForm({ settings }: { settings: OpsInstanceSettingsInput }) {
  const intl = useIntl();
  const { updateSettings } = useUpdateInstanceSettings();
  const values = useMemo<InstanceSettingsFormValues>(
    () => ({
      name: settings.name,
      defaultLocale: settings.defaultLocale === "de" ? "de" : "en",
      passwordSignIn: settings.passwordSignIn,
      requireMfa: settings.requireMfa,
      emailOtpSignIn: settings.emailOtpSignIn,
      socialSignIn: settings.socialSignIn,
      sessionTtlSeconds: settings.sessionTtlSeconds,
      refreshTtlSeconds: settings.refreshTtlSeconds,
      registration: settings.registration,
    }),
    [settings],
  );
  const { form, errors, saving, submit, discard } = useServerForm<InstanceSettingsFormValues>({
    schema: instanceSettingsSchema,
    defaultValues: values,
    values,
    onSubmit: updateSettings,
    successMessage: messages.saved.id,
  });
  const requireMfa = form.watch("requireMfa");
  /** The offered lifetimes and the stored one, which a configuration may set to another value. */
  const lifetimes = (stored: number) =>
    [...new Set([...LIFETIMES, stored])]
      .sort((left, right) => left - right)
      .map((seconds) => ({
        value: seconds,
        label: intl.formatMessage(messages.days, { count: Math.round((seconds / DAY) * 10) / 10 }),
      }));
  return (
    <SettingsForm errors={errors} onSubmit={submit} className="flex flex-col gap-6">
      <Section
        title={intl.formatMessage(messages.general)}
        description={intl.formatMessage(messages.generalText)}
      >
        <FormStack className="max-w-128">
          <RhfField
            control={form.control}
            name="name"
            required
            label={intl.formatMessage(messages.name)}
          >
            {({ field, status }) => (
              <Input {...field} aria-invalid={status === "error" || undefined} />
            )}
          </RhfField>
          <RhfField
            control={form.control}
            name="defaultLocale"
            label={intl.formatMessage(messages.locale)}
          >
            {({ field }) => (
              <SelectField<"en" | "de">
                value={field.value}
                onChange={field.onChange}
                options={[
                  { value: "en", label: intl.formatMessage(messages.english) },
                  { value: "de", label: intl.formatMessage(messages.german) },
                ]}
              />
            )}
          </RhfField>
        </FormStack>
      </Section>
      <Section
        title={intl.formatMessage(messages.signIn)}
        description={intl.formatMessage(messages.signInText)}
      >
        <div className="flex max-w-160 flex-col gap-2">
          {SIGN_IN_METHODS.map((method) => (
            <RhfField key={method.name} control={form.control} name={method.name}>
              {({ field }) => (
                <CheckboxCard
                  title={intl.formatMessage(method.title)}
                  description={intl.formatMessage(method.text)}
                  disabled={requireMfa}
                  checked={requireMfa ? method.name === "passwordSignIn" : field.value}
                  onChange={field.onChange}
                />
              )}
            </RhfField>
          ))}
          <RhfField control={form.control} name="requireMfa">
            {({ field }) => (
              <CheckboxCard
                title={intl.formatMessage(messages.mfa)}
                description={intl.formatMessage(messages.mfaText)}
                checked={field.value}
                onChange={(enabled) => {
                  if (enabled) {
                    form.setValue("passwordSignIn", true, { shouldDirty: true });
                  }
                  field.onChange(enabled);
                }}
              />
            )}
          </RhfField>
          <div className="grid grid-cols-2 gap-4 pt-2">
            <RhfField
              control={form.control}
              name="sessionTtlSeconds"
              label={intl.formatMessage(messages.session)}
            >
              {({ field }) => (
                <SelectField<number>
                  value={field.value}
                  onChange={field.onChange}
                  options={lifetimes(settings.sessionTtlSeconds)}
                />
              )}
            </RhfField>
            <RhfField
              control={form.control}
              name="refreshTtlSeconds"
              label={intl.formatMessage(messages.refresh)}
            >
              {({ field, status }) => (
                <SelectField<number>
                  value={field.value}
                  onChange={field.onChange}
                  invalid={status === "error"}
                  options={lifetimes(settings.refreshTtlSeconds)}
                />
              )}
            </RhfField>
          </div>
        </div>
      </Section>
      <Section
        title={intl.formatMessage(messages.registration)}
        description={intl.formatMessage(messages.registrationText)}
      >
        <div className="flex flex-col gap-4">
          <div className="max-w-160">
            <RhfField control={form.control} name="registration" group>
              {({ field }) => (
                <ChoiceField<RegistrationPolicy>
                  variant="list"
                  value={field.value}
                  onChange={field.onChange}
                  ariaLabel={intl.formatMessage(messages.registration)}
                  options={REGISTRATION.map(({ value, label, text }) => ({
                    value,
                    label: intl.formatMessage(label),
                    description: intl.formatMessage(text),
                  }))}
                />
              )}
            </RhfField>
          </div>
          <SettingsActions
            label={intl.formatMessage(messages.save)}
            saving={saving}
            disabled={!form.formState.isDirty}
            onDiscard={discard}
          />
        </div>
      </Section>
    </SettingsForm>
  );
}
