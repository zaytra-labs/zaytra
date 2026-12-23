import {
  SmtpConfigurationProvider as SmtpConnectionProvider,
  SmtpConfigurationSecurity as SmtpConnectionSecurity,
} from "@/graphql/types";
import type { SmtpProviderPreset } from "./graphql/operation-types";

export interface SmtpSettings {
  displayName: string;
  provider: SmtpConnectionProvider;
  host: string;
  port: number;
  security: SmtpConnectionSecurity;
  username?: string;
  password?: string;
}

/** Switching the provider replaces the server settings and keeps the name and the credential. */
export function applySmtpPreset(
  settings: SmtpSettings,
  presets: readonly SmtpProviderPreset[],
  provider: SmtpConnectionProvider,
): SmtpSettings {
  const preset = presets.find((candidate) => candidate.provider === provider);
  return {
    ...settings,
    provider,
    host: preset?.host ?? "",
    port: preset?.port ?? 587,
    security: preset?.security ?? SmtpConnectionSecurity.Starttls,
    username: preset?.username ?? "",
  };
}

export function isSmtpSettingsComplete(settings: SmtpSettings, hasStoredPassword = false): boolean {
  const username = settings.username?.trim();
  return Boolean(
    settings.displayName.trim() &&
    settings.host.trim() &&
    settings.port >= 1 &&
    settings.port <= 65535 &&
    (settings.provider === SmtpConnectionProvider.Custom || username) &&
    (!username || hasStoredPassword || settings.password?.trim()),
  );
}

/** Values for the API: trimmed, an empty username or credential is omitted. */
export function normalizeSmtpSettings(settings: SmtpSettings): SmtpSettings {
  return {
    ...settings,
    displayName: settings.displayName.trim(),
    host: settings.host.trim(),
    username: settings.username?.trim() || undefined,
    password: settings.password?.trim() || undefined,
  };
}
