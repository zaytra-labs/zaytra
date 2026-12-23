"use client";

import dynamic from "next/dynamic";
import { MODAL_SCOPE_PRESETS } from "@/layouts/modals/registry/scope-presets";
import type { IModalStackDefinition } from "@/layouts/modals/types";

/**
 * All modal stack definitions for the application.
 * This file is imported on the client side for modal stack registration.
 */
export function getModalStackDefinitions(): IModalStackDefinition[] {
  return [
    // ========================================
    // Audit log modal
    // ========================================
    {
      type: "audit-log",
      localization: { scopes: ["system"] },
      component: dynamic(() =>
        import("@/domains/audit/modals/audit-log-modal").then((m) => m.AuditLogModal),
      ),
    },
    // ========================================
    // App management modal
    // ========================================
    {
      type: "app-management",
      localization: { scopes: ["apps"] },
      component: dynamic(() =>
        import("@/domains/apps/management/modals/app-management-modal").then(
          (m) => m.AppManagementModal,
        ),
      ),
    },
    // ========================================
    // Workspace modals
    // ========================================
    // Invite Member modal
    {
      type: "workspace-invite-member",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.workspace] },
      component: dynamic(() =>
        import("@/domains/workspace/modals/invite-member-modal").then((m) => m.InviteMemberModal),
      ),
    },
    // Role modal (unified create/edit/view)
    {
      type: "workspace-role",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.workspace] },
      component: dynamic(() =>
        import("@/domains/workspace/modals/role-modal").then((m) => m.RoleModal),
      ),
    },
    // Delete Organization modal
    {
      type: "workspace-delete-organization",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.workspace] },
      component: dynamic(() =>
        import("@/domains/workspace/modals/delete-organization-modal").then(
          (m) => m.DeleteOrganizationModal,
        ),
      ),
    },
    {
      type: "system-notification-template",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.system] },
      component: dynamic(() =>
        import("@/domains/system/notifications/modals/notification-template-modal").then(
          (m) => m.NotificationTemplateModal,
        ),
      ),
    },
    {
      type: "general-settings-edit-project-settings",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.system] },
      component: dynamic(() =>
        import("@/domains/system/general-settings/modals/project-settings-modal").then(
          (m) => m.ProjectSettingsModal,
        ),
      ),
    },
    // ========================================
    // Profile modals
    // ========================================
    // Change Password modal
    {
      type: "profile-change-password",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.profile] },
      component: dynamic(() =>
        import("@/domains/profile/modals/change-password-modal").then((m) => m.ChangePasswordModal),
      ),
    },
    // Change Email modal
    {
      type: "profile-change-email",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.profile] },
      component: dynamic(() =>
        import("@/domains/profile/modals/change-email-modal").then((m) => m.ChangeEmailModal),
      ),
    },
    // Edit Organization modal
    {
      type: "workspace-edit-organization",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.workspace] },
      component: dynamic(() =>
        import("@/domains/workspace/modals/edit-organization-modal").then(
          (m) => m.EditOrganizationModal,
        ),
      ),
    },
    // Edit Profile modal
    {
      type: "profile-edit-profile",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.profile] },
      component: dynamic(() =>
        import("@/domains/profile/modals/edit-profile-modal").then((m) => m.EditProfileModal),
      ),
    },
    // Create Project modal
    {
      type: "workspace-create-project",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.workspace] },
      component: dynamic(() =>
        import("@/domains/workspace/modals/create-project-modal").then((m) => m.CreateProjectModal),
      ),
    },
    // Create Organization modal
    {
      type: "workspace-create-organization",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.workspace] },
      component: dynamic(() =>
        import("@/domains/workspace/modals/create-organization-modal").then(
          (m) => m.CreateOrganizationModal,
        ),
      ),
    },
    // ========================================
    // Picker modals
    // ========================================
    // Generic Entity Picker modal
    {
      type: "entity-picker",
      localization: { scopes: ["media"] },
      component: dynamic(() =>
        import("@/shared/components/entity-picker-modal/entity-picker-modal").then(
          (m) => m.EntityPickerModal,
        ),
      ),
    },
    // ========================================
    // Media modals
    // ========================================
    // Upload Media modal
    {
      type: "media-upload",
      localization: { scopes: ["media"] },
      component: dynamic(() =>
        import("@/domains/media/modals/upload-media-modal").then((m) => m.UploadMediaModal),
      ),
    },
    // ========================================
    // Operator console modals (Ops surface)
    // ========================================
    {
      type: "ops-invite-owner",
      surface: "ops",
      presentation: "dialog",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.ops] },
      component: dynamic(() =>
        import("@/domains/ops/organizations/modals/invite-owner-modal").then(
          (m) => m.InviteOwnerModal,
        ),
      ),
    },
    {
      type: "ops-hold",
      surface: "ops",
      presentation: "dialog",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.ops] },
      component: dynamic(() =>
        import("@/domains/ops/organization/modals/hold-modal").then((m) => m.HoldModal),
      ),
    },
    {
      type: "ops-propose-owner",
      surface: "ops",
      presentation: "dialog",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.ops] },
      component: dynamic(() =>
        import("@/domains/ops/organization/modals/propose-owner-modal").then(
          (m) => m.ProposeOwnerModal,
        ),
      ),
    },
    {
      type: "ops-create-profile",
      surface: "ops",
      presentation: "dialog",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.ops] },
      component: dynamic(() =>
        import("@/domains/ops/profiles/modals/create-profile-modal").then(
          (m) => m.CreateProfileModal,
        ),
      ),
    },
    {
      type: "ops-invite-operator",
      surface: "ops",
      presentation: "dialog",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.ops] },
      component: dynamic(() =>
        import("@/domains/ops/operators/modals/invite-operator-modal").then(
          (m) => m.InviteOperatorModal,
        ),
      ),
    },
    {
      type: "ops-disclose-payload",
      surface: "ops",
      presentation: "dialog",
      localization: { scopes: [...MODAL_SCOPE_PRESETS.ops] },
      component: dynamic(() =>
        import("@/domains/ops/runs/modals/disclose-payload-modal").then(
          (m) => m.DisclosePayloadModal,
        ),
      ),
    },
  ];
}
