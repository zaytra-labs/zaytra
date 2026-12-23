"use client";

import { Text, Title } from "zaytra/admin";
import { AuthGuard } from "@/domains/auth";
import { SplitScreen } from "@/shared/components/split-screen";
import { FormattedMessage } from "react-intl";

const styles = {
  container: "flex w-full max-w-[350px] flex-col gap-6",
  heading: "flex flex-col gap-2 text-center",
  title: "m-0 text-2xl leading-8 font-semibold tracking-tight",
  subtitle: "text-muted-foreground",
};

/**
 * Layout for onboarding pages.
 * Minimal UI focused on completing the onboarding flow.
 * Uses AuthGuard to ensure user is authenticated but does NOT use ProfileCompletionGuard
 * (since this is where users complete their profile).
 */
export function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <SplitScreen>
        <div className={styles.container}>
          <div className={styles.heading}>
            <Title level={1} className={styles.title}>
              <FormattedMessage id="admin.auth.onboardingLayout.completeYourProfile" />
            </Title>
            <Text className={styles.subtitle}>
              <FormattedMessage id="admin.auth.onboardingLayout.pleaseFillInTheRequiredInformationToConti" />
            </Text>
          </div>
          {children}
        </div>
      </SplitScreen>
    </AuthGuard>
  );
}
