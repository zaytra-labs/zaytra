"use client";

import { useState } from "react";
import { FormattedMessage } from "react-intl";
import { LuSave, LuX } from "react-icons/lu";
import { Button } from "zaytra/admin";
import type { SmtpProviderPreset } from "../graphql/operation-types";
import { isSmtpSettingsComplete, normalizeSmtpSettings, type SmtpSettings } from "../smtp-settings";
import { SmtpFields } from "./smtp-fields";

interface SmtpSettingsFormProps {
  disabled?: boolean;
  hasStoredPassword: boolean;
  initialValue: SmtpSettings;
  loading: boolean;
  presets: SmtpProviderPreset[];
  onCancel: () => void;
  onSubmit: (settings: SmtpSettings) => Promise<unknown>;
}

export function SmtpSettingsForm({
  disabled = false,
  hasStoredPassword,
  initialValue,
  loading,
  presets,
  onCancel,
  onSubmit,
}: SmtpSettingsFormProps) {
  const [settings, setSettings] = useState(initialValue);
  const dirty = JSON.stringify(settings) !== JSON.stringify(initialValue);

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit(normalizeSmtpSettings(settings));
      }}
    >
      <SmtpFields
        value={settings}
        onChange={setSettings}
        presets={presets}
        disabled={disabled}
        hasStoredPassword={hasStoredPassword}
      />
      {disabled ? null : (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" disabled={loading} onClick={onCancel}>
            <LuX aria-hidden />
            <FormattedMessage id="admin.app.zaytra-smtp.smtpSettingsForm.cancel" />
          </Button>
          <Button
            type="submit"
            disabled={!dirty || !isSmtpSettingsComplete(settings, hasStoredPassword)}
            loading={loading}
          >
            {loading ? null : <LuSave aria-hidden />}
            <FormattedMessage id="admin.app.zaytra-smtp.page.saveChanges" />
          </Button>
        </div>
      )}
    </form>
  );
}
