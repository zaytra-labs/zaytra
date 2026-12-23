/**
 * @e2eScope Ops settings
 * @e2e UI-oeml — Send a test email through the system transport
 * @e2e UI-oisr — Show the instance limits to a limited role without the settings
 */
"use client";

import { LuCircleCheck, LuMail, LuRefreshCw, LuTriangleAlert } from "react-icons/lu";
import { useIntl } from "react-intl";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  DataTableFrame,
  Section,
  TableCell,
  TableRow,
  useToast,
} from "zaytra/admin";
import { DataLayout } from "@/layouts/data";
import { OpsErrorState, useOpsErrorText } from "../../shared/components/ops-error";
import { CellText, OpsTable } from "../../shared/components/ops-table";
import { useOperatorExtensions } from "../../shared/extensions/operator-extensions";
import { formatDateTime } from "../../shared/format";
import { useOperatorSession } from "../../shared/session/operator-session";
import {
  InstanceLimitsCard,
  InstanceSettingsForm,
  MaintenanceCard,
  NoticesCard,
} from "../components";
import { useInstanceSettings, useTestSystemMail } from "../hooks";

const messages = {
  title: { id: "admin.ops.settings.title", defaultMessage: "Instance settings" },
  description: {
    id: "admin.ops.settings.description",
    defaultMessage: "Only an Owner can change these settings.",
  },
  installedTitle: {
    id: "admin.ops.settings.installedTitle",
    defaultMessage: "Installed on every runtime",
  },
  installedText: {
    id: "admin.ops.settings.installedText",
    defaultMessage:
      "Revision {revision}, confirmed {date}. A saved change shows Applying until every runtime confirms it.",
  },
  applyingTitle: {
    id: "admin.ops.settings.applyingTitle",
    defaultMessage: "Applying revision {revision}",
  },
  applyingText: {
    id: "admin.ops.settings.applyingText",
    defaultMessage:
      "Runtimes run revision {installed}. The change is installed when every runtime confirms it.",
  },
  failedTitle: {
    id: "admin.ops.settings.failedTitle",
    defaultMessage: "Revision {revision} was not installed",
  },
  mail: { id: "admin.ops.settings.mail", defaultMessage: "System email" },
  mailDescription: {
    id: "admin.ops.settings.mailDescription",
    defaultMessage: "Sends a test message to your address through the configured system mail.",
  },
  testMail: { id: "admin.ops.settings.testMail", defaultMessage: "Send test email" },
  mailSent: { id: "admin.ops.settings.mailSent", defaultMessage: "Test email sent" },
  extensions: { id: "admin.ops.settings.extensions", defaultMessage: "Console extensions" },
  extensionsDescription: {
    id: "admin.ops.settings.extensionsDescription",
    defaultMessage: "UI that platform services add to Ops. Read-only.",
  },
  extension: { id: "admin.ops.settings.extension", defaultMessage: "Extension" },
  service: { id: "admin.ops.settings.service", defaultMessage: "Service" },
  version: { id: "admin.ops.settings.version", defaultMessage: "Version" },
  slots: { id: "admin.ops.settings.slots", defaultMessage: "Slots" },
  noExtensions: {
    id: "admin.ops.settings.noExtensions",
    defaultMessage: "No extension is installed.",
  },
};

export default function SettingsPage() {
  const intl = useIntl();
  const toast = useToast();
  const errorText = useOpsErrorText();
  const { can } = useOperatorSession();
  const writable = can("settings:write");
  // Instance settings are readable with settings:write only; asking without it is a denied, audited
  // request.
  const settings = useInstanceSettings({ skip: !writable });
  const mail = useTestSystemMail();
  const { descriptors } = useOperatorExtensions();
  const state = settings.state;
  const desired = state?.desired;
  const installed = state?.installed?.revision;

  const sendTestMail = () =>
    mail.sendTestMail().then(
      () => toast.success(intl.formatMessage(messages.mailSent)),
      (failure: unknown) => toast.error(errorText(failure)),
    );

  return (
    <DataLayout
      name="ops-settings"
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.description)}
      loading={settings.loading}
    >
      <div className="flex flex-col gap-6">
        {settings.error && (
          <OpsErrorState error={settings.error} onRetry={() => void settings.refetch()} />
        )}
        {state && desired && (
          <>
            {state.error ? (
              <Alert variant="destructive">
                <LuTriangleAlert aria-hidden />
                <AlertTitle>
                  {intl.formatMessage(messages.failedTitle, { revision: desired.revision })}
                </AlertTitle>
                <AlertDescription>{state.error}</AlertDescription>
              </Alert>
            ) : installed === desired.revision ? (
              <Alert role="status">
                <LuCircleCheck aria-hidden />
                <AlertTitle>{intl.formatMessage(messages.installedTitle)}</AlertTitle>
                <AlertDescription>
                  {intl.formatMessage(messages.installedText, {
                    revision: desired.revision,
                    date: formatDateTime(state.confirmedAt),
                  })}
                </AlertDescription>
              </Alert>
            ) : (
              <Alert role="status">
                <LuRefreshCw aria-hidden />
                <AlertTitle>
                  {intl.formatMessage(messages.applyingTitle, { revision: desired.revision })}
                </AlertTitle>
                <AlertDescription>
                  {intl.formatMessage(messages.applyingText, { installed: installed ?? "—" })}
                </AlertDescription>
              </Alert>
            )}
            <InstanceSettingsForm settings={desired} />
            <MaintenanceCard maintenance={desired.maintenance} banner={desired.banner} />
          </>
        )}
        {writable && <NoticesCard />}
        {can("resources:read") && <InstanceLimitsCard />}
        {can("operators:manage") && (
          <Section
            title={intl.formatMessage(messages.mail)}
            description={intl.formatMessage(messages.mailDescription)}
          >
            <Button
              type="button"
              variant="outline"
              className="self-start"
              loading={mail.loading}
              onClick={() => void sendTestMail()}
            >
              {mail.loading ? null : <LuMail aria-hidden />}
              {intl.formatMessage(messages.testMail)}
            </Button>
          </Section>
        )}
        <Section
          title={intl.formatMessage(messages.extensions)}
          description={intl.formatMessage(messages.extensionsDescription)}
        >
          <DataTableFrame>
            <OpsTable
              columns={[
                { key: "extension", label: intl.formatMessage(messages.extension) },
                { key: "service", label: intl.formatMessage(messages.service) },
                { key: "version", label: intl.formatMessage(messages.version) },
                { key: "slots", label: intl.formatMessage(messages.slots) },
              ]}
              empty={descriptors.length ? undefined : intl.formatMessage(messages.noExtensions)}
            >
              {descriptors.map((extension) => (
                <TableRow key={extension.key}>
                  <TableCell>
                    <CellText mono title={extension.key} sub={extension.displayName} />
                  </TableCell>
                  <TableCell>
                    <CellText mono title={extension.owner.code} />
                  </TableCell>
                  <TableCell>{extension.version}</TableCell>
                  <TableCell>
                    <CellText mono title={extension.slots.map((slot) => slot.slot).join(", ")} />
                  </TableCell>
                </TableRow>
              ))}
            </OpsTable>
          </DataTableFrame>
        </Section>
      </div>
    </DataLayout>
  );
}
