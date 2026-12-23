"use client";

import { formatAdminMessage } from "@/localization";
import { useIntl } from "react-intl";

import { LuPencil as EditOutlined } from "react-icons/lu";
import { PanelBase } from "../components";
import { Text, Button } from "zaytra/admin";

// ============================================================================
// Styles
// ============================================================================

const styles = {
  label: "font-medium whitespace-nowrap text-foreground",
  icon: "text-base text-warning",
};

// ============================================================================
// Component
// ============================================================================

export interface EditingPanelProps {
  /** Number of unsaved changes */
  changesCount?: number;
  /** Whether there are unsaved changes */
  hasChanges: boolean;
  /** Whether save is in progress */
  saving?: boolean;
  /** Called when user clicks Save */
  onSave: () => void;
  /** Called when user clicks Discard */
  onCancel: () => void;
  /** Label for unsaved changes (default: "Unsaved changes") */
  label?: string;
  /** Label for save button (default: "Save") */
  saveLabel?: string;
  /** Label for discard button (default: "Discard") */
  discardLabel?: string;
  /** Panel width */
  width?: number | string;
  /** Custom class name */
  className?: string;
}

export function EditingPanel({
  changesCount,
  saving,
  onSave,
  onCancel,
  label: labelMessage = "admin.core.floatingPanelStack.presets.editingPanel.unsavedChanges",
  saveLabel: saveLabelMessage = "admin.core.floatingPanelStack.presets.editingPanel.save",
  discardLabel: discardLabelMessage = "admin.core.floatingPanelStack.presets.editingPanel.discard",
  width,
  className,
}: EditingPanelProps) {
  const adminIntl = useIntl();
  const label = formatAdminMessage(adminIntl, labelMessage);
  const saveLabel = formatAdminMessage(adminIntl, saveLabelMessage);
  const discardLabel = formatAdminMessage(adminIntl, discardLabelMessage);

  const displayLabel =
    changesCount !== undefined && changesCount > 0 ? `${label} (${changesCount})` : label;

  return (
    <PanelBase width={width} className={className}>
      <div className="flex flex-1 items-center gap-2 pr-4 pl-3">
        <EditOutlined className={styles.icon} />
        <Text className={styles.label} data-testid="editing-panel-changes-label">
          {displayLabel}
        </Text>
      </div>

      <div className="flex gap-2 items-center">
        <Button
          variant="outline"
          type="button"
          onClick={onCancel}
          disabled={saving}
          data-testid="editing-panel-discard-button"
        >
          {discardLabel}
        </Button>
        <Button
          type="button"
          onClick={onSave}
          loading={saving}
          data-testid="editing-panel-save-button"
        >
          {saveLabel}
        </Button>
      </div>
    </PanelBase>
  );
}
