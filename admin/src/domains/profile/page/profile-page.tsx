/**
 * @e2eScope Profile
 * @e2e SC-a5p4
 * @e2e SC-a5p6
 * @e2e UI-pr0f — Edit the name and the language in a window and show the result on the page
 * @e2e UI-pfem — Explain every refused email address and mark a new one as unverified
 * @e2e UI-pfcf — Confirm a new operator address from the inbox or cancel the change
 * @e2e UI-pfpw — Change the password only to a valid and repeated one
 * @e2e UI-pfsp — Set the first password of a user who signs in with a code
 * @e2e UI-pfss — List the signed-in devices and end their sessions
 * @e2e UI-pfth — Follow the theme of the system
 * @e2e UI-pfoi — Accept an operator invitation only from a verified user with the right code
 */
"use client";

import {
  LuMonitor as DesktopOutlined,
  LuSmartphone as MobileOutlined,
  LuCircleCheck as CheckCircleOutlined,
  LuSun as SunOutlined,
  LuMoon as MoonOutlined,
  LuInfo,
  LuLock,
  LuLogOut,
  LuMail,
  LuSunMoon,
  LuTrash2,
  LuX,
} from "react-icons/lu";
import { TwoFactorSettings } from "./two-factor-settings";
import { ChoiceField, type ChoiceOption } from "@/ui-kit/choice-field";
import {
  Button,
  DataTable,
  Text,
  Badge,
  Alert,
  AlertTitle,
  AlertDescription,
  Section,
  useToast,
  DangerZone,
  useConfirm,
} from "zaytra/admin";
import { SettingsLayout } from "@/domains/workspace/layout";
import { useThemeContext } from "@/ui-kit/theme/theme-context";
import { ProfileInfoHeader } from "../components";
import { asAuthError, pageSession } from "@/domains/auth/client";
import { AuthIssue, useRetryDelay } from "@/domains/auth/components/auth-issue";
import { useSession, useSignOut } from "@/domains/auth";
import { useEditProfileModal, useChangeEmailModal, useChangePasswordModal } from "../modals";
import { useUpdateProfile, useSessions, useRevokeSession } from "../hooks";
import { LocaleCode } from "@/graphql/types";
import { useIntl, FormattedMessage } from "react-intl";
import { useEffect, useState } from "react";

type ThemeChoice = "light" | "dark" | "auto";

/**
 * Parse user agent string to extract browser, OS, and device type.
 */
function parseUserAgent(userAgent: string | null | undefined): {
  browser: string;
  os: string;
  device: "desktop" | "mobile";
} {
  if (!userAgent) {
    return { browser: "Unknown", os: "Unknown", device: "desktop" };
  }

  // Detect browser
  let browser = "Unknown";
  if (userAgent.includes("Chrome") && !userAgent.includes("Edg")) {
    browser = "Chrome";
  } else if (userAgent.includes("Safari") && !userAgent.includes("Chrome")) {
    browser = "Safari";
  } else if (userAgent.includes("Firefox")) {
    browser = "Firefox";
  } else if (userAgent.includes("Edg")) {
    browser = "Edge";
  } else if (userAgent.includes("Opera") || userAgent.includes("OPR")) {
    browser = "Opera";
  }

  // Detect OS
  let os = "Unknown";
  if (userAgent.includes("Windows")) {
    os = "Windows";
  } else if (userAgent.includes("Mac OS X") || userAgent.includes("Macintosh")) {
    os = "macOS";
  } else if (userAgent.includes("Linux") && !userAgent.includes("Android")) {
    os = "Linux";
  } else if (userAgent.includes("Android")) {
    os = "Android";
  } else if (userAgent.includes("iPhone") || userAgent.includes("iPad")) {
    os = "iOS";
  }

  // Detect device type
  const isMobile =
    userAgent.includes("Mobile") ||
    userAgent.includes("Android") ||
    userAgent.includes("iPhone") ||
    userAgent.includes("iPad");

  return { browser, os, device: isMobile ? "mobile" : "desktop" };
}

const styles = {
  email: "flex flex-wrap items-center gap-2",
  passwordDots: "text-base tracking-[2px]",
  device: "flex min-w-0 items-center gap-3",
  deviceIcon: "size-4 flex-none text-muted-foreground",
  sessionsFooter: "flex pt-3",
  sessionsError: "flex flex-col items-start gap-3",
};

export default function ProfilePage() {
  const adminIntl = useIntl();
  const toast = useToast();
  const { user, refetch } = useSession();
  const { push: pushEditProfileModal } = useEditProfileModal();
  const { push: pushChangeEmailModal } = useChangeEmailModal();
  const { push: pushChangePasswordModal } = useChangePasswordModal();
  const { themePreference, setThemePreference } = useThemeContext();
  const { updateProfile } = useUpdateProfile();
  const {
    account,
    sessions,
    loading: sessionsLoading,
    error: deviceError,
    refetch: reloadSessions,
  } = useSessions();
  const { revoke, loading: revoking } = useRevokeSession(reloadSessions);
  const { signOut, loading: leaving } = useSignOut();
  const confirm = useConfirm();
  const retryAfter = useRetryDelay(deviceError);
  const [showProfileUpdatedMessage, setShowProfileUpdatedMessage] = useState(false);
  const themeOptions: ChoiceOption<ThemeChoice>[] = [
    {
      value: "light",
      icon: <SunOutlined />,
      label: adminIntl.formatMessage({ id: "admin.profile.page.profilePage.light" }),
      description: adminIntl.formatMessage({
        id: "admin.profile.page.profilePage.classicLightTheme",
      }),
    },
    {
      value: "dark",
      icon: <MoonOutlined />,
      label: adminIntl.formatMessage({ id: "admin.profile.page.profilePage.dark" }),
      description: adminIntl.formatMessage({ id: "admin.profile.page.profilePage.easyOnTheEyes" }),
    },
    {
      value: "auto",
      icon: <LuSunMoon />,
      label: adminIntl.formatMessage({ id: "admin.profile.page.profilePage.auto" }),
      description: adminIntl.formatMessage({
        id: "admin.profile.page.profilePage.matchSystemSettings",
      }),
    },
  ];

  useEffect(() => {
    if (!showProfileUpdatedMessage) {
      return;
    }

    toast.success("admin.profile.page.profilePage.profileUpdatedSuccessfully");
    setShowProfileUpdatedMessage(false);
  }, [toast, showProfileUpdatedMessage]);

  const handleEditProfile = () => {
    if (!user?.id) {
      return;
    }

    pushEditProfileModal({
      userId: user.id,
      firstName: user?.firstName || "",
      lastName: user?.lastName || "",
      currentAvatar: user?.avatar?.url ?? null,
      currentAvatarId: user?.avatar?.id ?? null,
      locale: user?.locale || LocaleCode.En,
      onSave: async (values: {
        firstName: string;
        lastName: string;
        avatarId?: string | null;
        locale: LocaleCode;
      }) => {
        // Errors go to the modal: it stays open and shows them in the fields and the banner
        const profileResult = await updateProfile({
          firstName: values.firstName || undefined,
          lastName: values.lastName || undefined,
          locale: values.locale,
          avatarId: values.avatarId,
        });

        if (profileResult.userErrors.length > 0) {
          return { userErrors: profileResult.userErrors };
        }

        // Avatar is already uploaded via useAvatarUpload in the modal
        // Just refetch to get updated data
        await refetch();
        setShowProfileUpdatedMessage(true);
      },
    });
  };

  const handleChangeEmail = () => {
    pushChangeEmailModal({
      currentEmail: user?.email ?? "",
      onChange: reloadSessions,
    });
  };

  const handleChangePassword = () => {
    pushChangePasswordModal({
      action: account?.canSetPassword ? "set" : "change",
      onChange: reloadSessions,
    });
  };

  const handleRevokeSession = async (sessionId: string) => {
    const count = await revoke(sessionId);
    if (count) {
      toast.success("admin.profile.page.profilePage.sessionRevoked");
    }
  };

  const handleSignOutOthers = async () => {
    const count = await revoke();
    if (count !== undefined) {
      toast.success(
        adminIntl.formatMessage(
          { id: "admin.profile.page.profilePage.sessionsSignedOut" },
          { count },
        ),
      );
    }
  };

  const cancelEmail = async () => {
    pageSession.dismiss();
    try {
      await pageSession.account("email/cancel", {});
      await reloadSessions();
    } catch (error) {
      pageSession.notify(asAuthError(error));
    }
  };

  const formatLastActive = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);

    if (minutes < 1) {
      return adminIntl.formatMessage({ id: "admin.profile.page.profilePage.justNow" });
    }
    if (minutes < 60) {
      return adminIntl.formatRelativeTime(-minutes, "minute");
    }
    if (hours < 24) {
      return adminIntl.formatRelativeTime(-hours, "hour");
    }
    return adminIntl.formatDate(date);
  };

  return (
    <SettingsLayout name="profile">
      {user && <ProfileInfoHeader user={user} onEdit={handleEditProfile} />}

      {/* Email Section */}
      <Section
        variant="plain"
        title={adminIntl.formatMessage({
          id: "admin.profile.page.profilePage.email",
        })}
        actions={
          account?.canChangeEmail && (
            <Button variant="outline" size="sm" type="button" onClick={handleChangeEmail}>
              <LuMail aria-hidden />
              <FormattedMessage id="admin.profile.page.profilePage.changeEmail" />
            </Button>
          )
        }
      >
        <div className={styles.email}>
          <Text strong>{user?.email}</Text>
          {user?.emailVerified && (
            <Badge variant="success">
              <CheckCircleOutlined />
              <FormattedMessage id="admin.profile.page.profilePage.verified" />
            </Badge>
          )}
        </div>
        {account?.emailChangePending && (
          <Alert variant="info" className="mt-3">
            <LuInfo />
            <AlertTitle>
              <FormattedMessage id="admin.auth.session.emailPending" />
            </AlertTitle>
            <AlertDescription>
              <Button variant="outline" size="sm" type="button" onClick={cancelEmail}>
                <FormattedMessage id="admin.auth.session.cancelEmail" />
              </Button>
            </AlertDescription>
          </Alert>
        )}
      </Section>

      {(account?.canChangePassword || account?.canSetPassword) && (
        <Section
          variant="plain"
          title={adminIntl.formatMessage({
            id: "admin.profile.page.profilePage.password",
          })}
          actions={
            <Button variant="outline" size="sm" type="button" onClick={handleChangePassword}>
              <LuLock aria-hidden />
              <FormattedMessage
                id={
                  account.canSetPassword
                    ? "admin.profile.page.profilePage.setPassword"
                    : "admin.profile.page.profilePage.changePassword"
                }
              />
            </Button>
          }
        >
          {account.canSetPassword ? (
            <Text tone="secondary">
              <FormattedMessage id="admin.profile.page.profilePage.noPassword" />
            </Text>
          ) : (
            <Text className={styles.passwordDots} aria-hidden>
              •••••
            </Text>
          )}
        </Section>
      )}

      {account?.canChangePassword && account.twoFactorEnabled !== undefined && (
        <Section
          variant="plain"
          title={adminIntl.formatMessage({
            id: "admin.profile.page.profilePage.twoFactorAuthentication",
          })}
        >
          {account.requireMfa && account.twoFactorEnabled ? (
            <p>{adminIntl.formatMessage({ id: "admin.profile.factor.required" })}</p>
          ) : (
            <TwoFactorSettings
              key={String(account.twoFactorEnabled)}
              enabled={account.twoFactorEnabled}
            />
          )}
        </Section>
      )}

      {/* Appearance Section */}
      <Section
        variant="plain"
        title={adminIntl.formatMessage({
          id: "admin.profile.page.profilePage.appearance",
        })}
      >
        <ChoiceField<ThemeChoice>
          variant="cards"
          columns={3}
          ariaLabel={adminIntl.formatMessage({
            id: "admin.profile.page.profilePage.appearance",
          })}
          value={themePreference}
          onChange={setThemePreference}
          options={themeOptions}
        />
      </Section>

      {/* Active Sessions Section */}
      <Section
        variant="plain"
        title={adminIntl.formatMessage({
          id: "admin.profile.page.profilePage.activeSessions",
        })}
        actions={
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={revoking || leaving || !sessions.some((session) => !session.isCurrent)}
            onClick={() => void handleSignOutOthers()}
          >
            <FormattedMessage id="admin.profile.page.profilePage.signOutAllOtherSessions" />
          </Button>
        }
      >
        {deviceError ? (
          <div className={styles.sessionsError}>
            <AuthIssue issue={deviceError} seconds={retryAfter} />
            <Button
              variant="outline"
              type="button"
              disabled={!!retryAfter}
              onClick={reloadSessions}
            >
              <FormattedMessage id="admin.auth.session.retry" />
            </Button>
          </div>
        ) : (
          <DataTable
            label={adminIntl.formatMessage({
              id: "admin.profile.page.profilePage.activeSessions",
            })}
            rows={sessions}
            rowKey={(session) => session.id}
            loading={sessionsLoading && !sessions.length}
            empty={<FormattedMessage id="admin.profile.page.profilePage.noActiveSessions" />}
            columns={[
              {
                key: "device",
                label: <FormattedMessage id="admin.profile.page.profilePage.device" />,
                className: "w-[45%]",
                render: (session) => {
                  const { browser, os, device } = parseUserAgent(session.userAgent);
                  const DeviceIcon = device === "desktop" ? DesktopOutlined : MobileOutlined;
                  return (
                    <span className={styles.device}>
                      <DeviceIcon aria-hidden className={styles.deviceIcon} />
                      <Text strong truncate>
                        {browser} <FormattedMessage id="admin.profile.page.profilePage.on" /> {os}
                      </Text>
                      {session.isCurrent && (
                        <Badge variant="outline">
                          <FormattedMessage id="admin.profile.page.profilePage.currentSession" />
                        </Badge>
                      )}
                    </span>
                  );
                },
              },
              {
                key: "details",
                label: <FormattedMessage id="admin.profile.page.profilePage.details" />,
                className: "whitespace-normal",
                render: (session) => (
                  <Text tone="secondary">
                    {session.ipAddress ||
                      adminIntl.formatMessage({
                        id: "admin.profile.page.profilePage.unknownIp",
                      })}{" "}
                    <FormattedMessage id="admin.profile.page.profilePage.lastActive" />{" "}
                    {formatLastActive(session.updatedAt)}
                  </Text>
                ),
              },
              {
                key: "actions",
                label: <FormattedMessage id="admin.profile.page.profilePage.actions" />,
                hideLabel: true,
                align: "end",
                className: "w-32",
                render: (session) =>
                  session.isCurrent ? null : (
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      disabled={revoking || leaving}
                      onClick={() => void handleRevokeSession(session.id)}
                    >
                      <LuX aria-hidden />
                      <FormattedMessage id="admin.profile.page.profilePage.revoke" />
                    </Button>
                  ),
              },
            ]}
          />
        )}
        {account && (
          <div className={styles.sessionsFooter}>
            <Button
              variant="destructive"
              type="button"
              loading={leaving}
              disabled={revoking}
              onClick={() =>
                void confirm({
                  title: <FormattedMessage id="admin.auth.session.confirmLogoutAll" />,
                }).then((confirmed) => {
                  if (confirmed) {
                    void signOut({ allSessions: true });
                  }
                  return undefined;
                })
              }
            >
              <LuLogOut aria-hidden />
              <FormattedMessage id="admin.auth.session.logoutAll" />
            </Button>
          </div>
        )}
      </Section>

      {/* Danger Zone */}
      <DangerZone
        rows={[
          {
            key: "delete-account",
            // The platform has no operation that deletes an account, so the page says who can help.
            disabled: true,
            title: adminIntl.formatMessage({
              id: "admin.profile.page.profilePage.deleteAccount",
            }),
            description: adminIntl.formatMessage({
              id: "admin.profile.page.profilePage.deleteAccountUnavailable",
            }),
            actionLabel: adminIntl.formatMessage({
              id: "admin.profile.page.profilePage.deleteAccount",
            }),
            icon: <LuTrash2 />,
            onAction: () => undefined,
          },
        ]}
      />
    </SettingsLayout>
  );
}
