/**
 * @e2eScope Ops settings
 * @e2e UI-omnt — Turn maintenance on with a banner and turn it off
 */
"use client";

import { useMemo } from "react";
import { useIntl } from "react-intl";
import { Section, Switch, Textarea } from "zaytra/admin";
import { FormStack } from "@/ui-kit/form-stack";
import { RhfField } from "@/ui-kit/rhf-field";
import { useServerForm } from "@/ui-kit/server-form";
import { useOperatorSession } from "../../shared/session/operator-session";
import { useSetMaintenance } from "../hooks";
import { maintenanceSchema, type MaintenanceFormValues } from "./maintenance-schema";
import { SettingsActions, SettingsForm } from "./settings-form";

const messages = {
  title: { id: "admin.ops.maintenance.title", defaultMessage: "Maintenance" },
  text: {
    id: "admin.ops.maintenance.text",
    defaultMessage:
      "Closes ordinary tenant access and shows the banner. Turning it off leaves tenant holds as they are.",
  },
  mode: { id: "admin.ops.maintenance.mode", defaultMessage: "Maintenance mode" },
  on: { id: "admin.ops.maintenance.on", defaultMessage: "On. Tenants cannot work." },
  off: { id: "admin.ops.maintenance.off", defaultMessage: "Off. Tenants work normally." },
  banner: { id: "admin.ops.maintenance.banner", defaultMessage: "Banner" },
  bannerHint: {
    id: "admin.ops.maintenance.bannerHint",
    defaultMessage: "Shown to everyone while maintenance is on.",
  },
  bannerTooLong: {
    id: "admin.ops.maintenance.bannerTooLong",
    defaultMessage: "Use at most 512 characters",
  },
  bannerRequired: {
    id: "admin.ops.maintenance.bannerRequired",
    defaultMessage: "Tell tenants why access is closed",
  },
  save: { id: "admin.ops.maintenance.save", defaultMessage: "Save maintenance" },
  saved: { id: "admin.ops.maintenance.saved", defaultMessage: "Maintenance saved" },
};

/** Maintenance switch and its banner. */
export function MaintenanceCard({ maintenance, banner }: MaintenanceFormValues) {
  const intl = useIntl();
  const { can } = useOperatorSession();
  const { setMaintenance } = useSetMaintenance();
  const values = useMemo(() => ({ maintenance, banner }), [maintenance, banner]);
  const { form, errors, saving, submit } = useServerForm<MaintenanceFormValues>({
    schema: maintenanceSchema,
    defaultValues: values,
    values,
    onSubmit: (next) => setMaintenance(next.maintenance, next.banner),
    successMessage: messages.saved.id,
  });
  const writable = can("maintenance:manage");
  return (
    <Section
      title={intl.formatMessage(messages.title)}
      description={intl.formatMessage(messages.text)}
      tone={maintenance ? "warning" : undefined}
    >
      <SettingsForm errors={errors} onSubmit={submit}>
        <fieldset disabled={!writable} className="m-0 min-w-0 border-0 p-0">
          <FormStack className="max-w-160">
            <RhfField control={form.control} name="maintenance">
              {({ field }) => (
                <div className="flex flex-col gap-2">
                  <label className="flex w-fit items-center gap-2 text-sm font-medium">
                    <Switch
                      checked={field.value}
                      disabled={!writable}
                      onCheckedChange={field.onChange}
                    />
                    {intl.formatMessage(messages.mode)}
                  </label>
                  <span className="text-sm text-muted-foreground">
                    {intl.formatMessage(field.value ? messages.on : messages.off)}
                  </span>
                </div>
              )}
            </RhfField>
            <RhfField
              control={form.control}
              name="banner"
              label={intl.formatMessage(messages.banner)}
              help={intl.formatMessage(messages.bannerHint)}
            >
              {({ field, status }) => (
                <Textarea
                  {...field}
                  rows={2}
                  maxLength={512}
                  aria-invalid={status === "error" || undefined}
                />
              )}
            </RhfField>
          </FormStack>
        </fieldset>
        {writable && (
          <SettingsActions
            label={intl.formatMessage(messages.save)}
            saving={saving}
            disabled={!form.formState.isDirty}
          />
        )}
      </SettingsForm>
    </Section>
  );
}
