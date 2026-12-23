"use client";

import { FormattedMessage, useIntl } from "react-intl";
import { cn, Text } from "zaytra/admin";
import { PERMISSION_PRESETS, detectPreset } from "../constants";
import type { FormPermission } from "../types";

const styles = {
  root: "flex flex-col gap-2",
  cards: "grid grid-cols-4 gap-2 max-[701px]:grid-cols-2",
  card: "flex flex-col items-start gap-2 rounded-lg border border-border bg-card p-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
  cardSelected: "border-foreground",
  cardDisabled: "opacity-50",
  cardInteractive: "cursor-pointer hover:border-input hover:bg-muted/50",
  icon: "flex size-8 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground",
};

interface IPermissionPresetsProps {
  resources: string[];
  permissions: FormPermission[];
  onChange: (permissions: FormPermission[]) => void;
  disabled?: boolean;
}

/** Quick setup of a role: a preset fills the matrix, "Custom" only reports an individual setup. */
export const PermissionPresets = ({
  resources,
  permissions,
  onChange,
  disabled = false,
}: IPermissionPresetsProps) => {
  const intl = useIntl();
  const currentPreset = detectPreset(permissions);

  return (
    <div className={styles.root}>
      <Text strong>
        <FormattedMessage id="admin.workspace.roleModal.permissionPresets.quickSetup" />
      </Text>
      <div
        role="radiogroup"
        aria-label={intl.formatMessage({
          id: "admin.workspace.roleModal.permissionPresets.quickSetup",
        })}
        className={styles.cards}
      >
        {PERMISSION_PRESETS.map(({ id, icon, label, description, getPermissions }) => {
          const selected = currentPreset === id;
          const interactive = !disabled && getPermissions !== undefined;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={!interactive}
              className={cn(
                styles.card,
                interactive && styles.cardInteractive,
                selected && styles.cardSelected,
                disabled && !selected && styles.cardDisabled,
              )}
              onClick={() => getPermissions && onChange(getPermissions(resources))}
            >
              <span className={styles.icon}>{icon}</span>
              <Text strong>{label}</Text>
              <Text tone="secondary" className="text-xs">
                {description}
              </Text>
            </button>
          );
        })}
      </div>
      <Text tone="secondary">
        <FormattedMessage id="admin.workspace.roleModal.permissionPresets.selectAPresetToQuicklyConfigurePermissions" />
      </Text>
    </div>
  );
};
