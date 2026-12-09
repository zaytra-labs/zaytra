"use client";

import { Typography, Button, Tag, Dropdown } from "antd";
import { createStyles } from "antd-style";
import {
  LuLockKeyhole as LockOutlined,
  LuMonitor as DesktopOutlined,
  LuSmartphone as MobileOutlined,
  LuX as CloseOutlined,
  LuEllipsis as MoreOutlined,
  LuCircleCheck as CheckCircleOutlined,
  LuSun as SunOutlined,
  LuMoon as MoonOutlined,
} from "react-icons/lu";
import { ChoiceField, type ChoiceOption } from "@/ui-kit/choice-field";
import { EmptyState } from "zaytra/admin";
import { Section } from "zaytra/admin";
import { useToast } from "zaytra/admin";
import { SettingsLayout } from "@/domains/workspace/layout";
import { DangerZone } from "zaytra/admin";
import { useThemeContext } from "@/ui-kit/theme/theme-context";
import { ProfileInfoHeader } from "../components";
import { useSession } from "@/domains/auth";
import { useEditProfileModal, useChangeEmailModal, useChangePasswordModal } from "../modals";
import { useUpdateProfile, useSessions, useRevokeSession } from "../hooks";
import { LocaleCode } from "@/graphql/types";
import { MdBrightness4 } from "react-icons/md";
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

const useStyles = createStyles(({ token }) => ({
  emailRow: {
    display: "flex",
    alignItems: "center",
  },
  emailInfo: {
    display: "flex",
    alignItems: "center",
    gap: token.marginSM,
  },
  verified: {
    color: token.colorSuccess,
    display: "flex",
    alignItems: "center",
    gap: 4,
  },
  passwordRow: {
    display: "flex",
    alignItems: "center",
  },
  passwordInfo: {
    display: "flex",
    flexDirection: "column",
  },
  passwordDots: {
    fontSize: token.fontSizeLG,
    letterSpacing: 2,
  },
  passwordMeta: {
    color: token.colorTextSecondary,
    fontSize: token.fontSizeSM,
  },
  twoFactorRow: {
    display: "flex",
    alignItems: "center",
  },
  twoFactorInfo: {
    display: "flex",
    alignItems: "center",
    gap: token.marginSM,
  },
  twoFactorIcon: {
    fontSize: 24,
    color: token.colorTextSecondary,
  },
  sessionItem: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: `${token.paddingSM}px ${token.padding}px`,
    backgroundColor: token.colorBgLayout,
    borderRadius: token.borderRadius,
    marginBottom: token.marginSM,
  },
  sessionInfo: {
    display: "flex",
    alignItems: "center",
    gap: token.marginSM,
  },
  sessionIcon: {
    fontSize: 20,
    color: token.colorTextSecondary,
  },
  sessionDetails: {
    display: "flex",
    flexDirection: "column",
  },
  sessionDevice: {
    fontWeight: 500,
  },
  sessionMeta: {
    color: token.colorTextSecondary,
    fontSize: token.fontSizeSM,
  },
}));

export default function ProfilePage() {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const toast = useToast();
  const { user, refetch } = useSession();
  const { push: pushEditProfileModal } = useEditProfileModal();
  const { push: pushChangeEmailModal } = useChangeEmailModal();
  const { push: pushChangePasswordModal } = useChangePasswordModal();
  const { themePreference, setThemePreference } = useThemeContext();
  const { updateProfile } = useUpdateProfile();
  const { sessions, loading: sessionsLoading } = useSessions();
  const { revokeSession, revokeAllSessions } = useRevokeSession();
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
      icon: <MdBrightness4 />,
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
    });
  };

  const handleChangePassword = () => {
    pushChangePasswordModal({});
  };

  const handleEnable2FA = () => {
    toast.info("admin.profile.page.profilePage.2faSetupModalWouldOpen");
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      const result = await revokeSession(sessionId);
      if (
        toast.userErrors(result.userErrors, "admin.profile.page.profilePage.failedToRevokeSession")
      ) {
        return;
      }
      toast.success("admin.profile.page.profilePage.sessionRevoked");
    } catch {
      toast.error("admin.profile.page.profilePage.failedToRevokeSession");
    }
  };

  const handleSignOutAll = async () => {
    try {
      const result = await revokeAllSessions();
      if (
        toast.userErrors(
          result.userErrors,
          "admin.profile.page.profilePage.failedToSignOutOtherSessions",
        )
      ) {
        return;
      }
      toast.success(
        adminIntl.formatMessage(
          { id: "admin.profile.page.profilePage.sessionsSignedOut" },
          { count: result.revokedCount },
        ),
      );
    } catch {
      toast.error("admin.profile.page.profilePage.failedToSignOutOtherSessions");
    }
  };

  const handleDeleteAccount = () => {
    toast.info("admin.profile.page.profilePage.deleteAccountModalWouldOpen");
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
    return date.toLocaleDateString();
  };

  return (
    <SettingsLayout name="profile">
      {user && <ProfileInfoHeader user={user} onEdit={handleEditProfile} />}

      {/* Email Section */}
      <Section
        title={adminIntl.formatMessage({
          id: "admin.profile.page.profilePage.email",
        })}
        actions={
          <Dropdown
            menu={{
              items: [
                {
                  key: "change",
                  label: adminIntl.formatMessage({
                    id: "admin.profile.page.profilePage.changeEmail",
                  }),
                },
              ],
              onClick: handleChangeEmail,
            }}
            trigger={["click"]}
          >
            <Button size="small" icon={<MoreOutlined />} />
          </Dropdown>
        }
      >
        <div className={styles.emailRow}>
          <div className={styles.emailInfo}>
            <Typography.Text strong>{user?.email}</Typography.Text>
            {user?.emailVerified && (
              <span className={styles.verified}>
                <CheckCircleOutlined />
                <FormattedMessage id="admin.profile.page.profilePage.verified" />
              </span>
            )}
          </div>
        </div>
      </Section>

      {/* Password Section */}
      <Section
        title={adminIntl.formatMessage({
          id: "admin.profile.page.profilePage.password",
        })}
        actions={
          <Dropdown
            menu={{
              items: [
                {
                  key: "change",
                  label: adminIntl.formatMessage({
                    id: "admin.profile.page.profilePage.changePassword",
                  }),
                },
              ],
              onClick: handleChangePassword,
            }}
            trigger={["click"]}
          >
            <Button size="small" icon={<MoreOutlined />} />
          </Dropdown>
        }
      >
        <div className={styles.passwordRow}>
          <div className={styles.passwordInfo}>
            <Typography.Text className={styles.passwordDots}>•••••</Typography.Text>
            <Typography.Text className={styles.passwordMeta}>
              <FormattedMessage id="admin.profile.page.profilePage.lastChanged3MonthsAgo" />
            </Typography.Text>
          </div>
        </div>
      </Section>

      {/* Two-Factor Authentication Section */}
      <Section
        title={adminIntl.formatMessage({
          id: "admin.profile.page.profilePage.twoFactorAuthentication",
        })}
        actions={
          <Dropdown
            menu={{
              items: [
                {
                  key: "enable",
                  label: adminIntl.formatMessage({
                    id: "admin.profile.page.profilePage.enable2fa",
                  }),
                },
              ],
              onClick: handleEnable2FA,
            }}
            trigger={["click"]}
          >
            <Button size="small" icon={<MoreOutlined />} />
          </Dropdown>
        }
      >
        <div className={styles.twoFactorRow}>
          <div className={styles.twoFactorInfo}>
            <LockOutlined className={styles.twoFactorIcon} />
            <div>
              <Typography.Text strong>
                <FormattedMessage id="admin.profile.page.profilePage.notEnabled" />
              </Typography.Text>
              <br />
              <Typography.Text type="secondary">
                <FormattedMessage id="admin.profile.page.profilePage.addAnExtraLayerOfSecurityToYourAccount" />
              </Typography.Text>
            </div>
          </div>
        </div>
      </Section>

      {/* Appearance Section */}
      <Section
        title={adminIntl.formatMessage({
          id: "admin.profile.page.profilePage.appearance",
        })}
      >
        <ChoiceField<ThemeChoice>
          variant="cards"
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
        title={adminIntl.formatMessage({
          id: "admin.profile.page.profilePage.activeSessions",
        })}
        actions={
          <Dropdown
            menu={{
              items: [
                {
                  key: "signout-all",
                  label: adminIntl.formatMessage({
                    id: "admin.profile.page.profilePage.signOutAllOtherSessions",
                  }),
                  danger: true,
                },
              ],
              onClick: handleSignOutAll,
            }}
            trigger={["click"]}
          >
            <Button size="small" icon={<MoreOutlined />} />
          </Dropdown>
        }
        loading={sessionsLoading}
      >
        {sessions.length === 0 ? (
          <EmptyState
            title={<FormattedMessage id="admin.profile.page.profilePage.noActiveSessions" />}
          />
        ) : (
          sessions.map((session) => {
            const { browser, os, device } = parseUserAgent(session.userAgent);
            return (
              <div key={session.id} className={styles.sessionItem}>
                <div className={styles.sessionInfo}>
                  {device === "desktop" ? (
                    <DesktopOutlined className={styles.sessionIcon} />
                  ) : (
                    <MobileOutlined className={styles.sessionIcon} />
                  )}
                  <div className={styles.sessionDetails}>
                    <Typography.Text className={styles.sessionDevice}>
                      {browser} <FormattedMessage id="admin.profile.page.profilePage.on" /> {os}
                      {session.isCurrent && (
                        <Tag variant="outlined" color="blue" style={{ marginLeft: 8 }}>
                          <FormattedMessage id="admin.profile.page.profilePage.currentSession" />
                        </Tag>
                      )}
                    </Typography.Text>
                    <Typography.Text className={styles.sessionMeta}>
                      {session.ipAddress ||
                        adminIntl.formatMessage({
                          id: "admin.profile.page.profilePage.unknownIp",
                        })}{" "}
                      <FormattedMessage id="admin.profile.page.profilePage.lastActive" />{" "}
                      {formatLastActive(session.updatedAt)}
                    </Typography.Text>
                  </div>
                </div>
                {!session.isCurrent && (
                  <Button
                    danger
                    size="small"
                    icon={<CloseOutlined />}
                    onClick={() => handleRevokeSession(session.id)}
                  >
                    <FormattedMessage id="admin.profile.page.profilePage.revoke" />
                  </Button>
                )}
              </div>
            );
          })
        )}
      </Section>

      {/* Danger Zone */}
      <DangerZone
        rows={[
          {
            key: "delete-account",
            confirmDisabled: true,
            title: adminIntl.formatMessage({
              id: "admin.profile.page.profilePage.deleteAccount",
            }),
            description: adminIntl.formatMessage({
              id: "admin.profile.page.profilePage.permanentlyDeleteYourAccountAndAllYourDat",
            }),
            actionLabel: adminIntl.formatMessage({
              id: "admin.profile.page.profilePage.deleteAccount",
            }),
            onAction: handleDeleteAccount,
          },
        ]}
      />
    </SettingsLayout>
  );
}
