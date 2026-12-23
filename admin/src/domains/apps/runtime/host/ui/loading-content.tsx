"use client";

import { Section, Spinner, cn, SkeletonParagraph } from "zaytra/admin";
import { useIntl } from "react-intl";

const styles = {
  loading: "flex-1 min-h-90 relative",
  skeletons: "flex flex-col gap-4",
  indicator: "inset-0 pointer-events-none absolute",
};

export function ExtensionLoadingContent() {
  const adminIntl = useIntl();

  return (
    <div className={styles.loading}>
      <div aria-hidden className={styles.skeletons}>
        <Section>
          <SkeletonParagraph rows={2} />
        </Section>
        <Section>
          <SkeletonParagraph rows={4} />
        </Section>
        <Section>
          <SkeletonParagraph rows={3} />
        </Section>
      </div>
      <div
        className={cn("flex items-center justify-center", styles.indicator)}
        aria-label={adminIntl.formatMessage({
          id: "admin.apps.sdk.ui.adminAppLoadingContent.loadingAppPage",
        })}
        role="status"
      >
        <Spinner className="size-3.5 text-muted-foreground" />
      </div>
    </div>
  );
}
