"use client";
import { useIntl } from "react-intl";
import { ErrorState } from "zaytra/admin";
import { KPITile } from "@/ui-kit/kpi-tile";
import { useSummary } from "../hooks/use-summary";
import { messages } from "../messages";
import { useStyles } from "./styles";

export function Summary({
  applicationId,
  available,
}: {
  applicationId: string;
  available: boolean;
}) {
  const intl = useIntl();
  const { styles } = useStyles();
  const { summary, error } = useSummary(applicationId, available);
  return (
    <>
      {error && (
        <ErrorState
          title={intl.formatMessage(messages.summaryError)}
          description={error.message}
          testId="workflow-control-summary-error"
        />
      )}
      <div className={styles.stats}>
        {(["pending", "enqueued", "errors"] as const).map((key) => (
          <KPITile
            key={key}
            label={intl.formatMessage(key === "errors" ? messages.errors24 : messages[key])}
            value={
              !available || error || !summary
                ? "—"
                : summary[key]
                    .reduce((total, row) => total + BigInt(row.count ?? "0"), BigInt(0))
                    .toLocaleString(intl.locale)
            }
            secondary={intl.formatMessage(messages.allRuns)}
          />
        ))}
      </div>
    </>
  );
}
