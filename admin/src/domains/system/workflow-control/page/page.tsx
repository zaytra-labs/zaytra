"use client";
import { useEffect, useState } from "react";
import { Tabs } from "antd";
import { useIntl } from "react-intl";
import { DataLayout } from "@/layouts/data";
import { EmptyState, ErrorState } from "zaytra/admin";
import { useApplications } from "../hooks/use-applications";
import { useRefreshControl } from "../hooks/use-refresh-control";
import { useApplicationQuery } from "../hooks/use-application-query";
import { APPLICATION_QUERY } from "../graphql/queries";
import { RunList } from "../components/run-list";
import { QueueList } from "../components/queue-list";
import { ExecutorList } from "../components/executor-list";
import { DefinitionList } from "../components/definition-list";
import { useStyles } from "../components/styles";
import { messages } from "../messages";

export default function WorkflowControlPage() {
  const intl = useIntl();
  const { styles } = useStyles();
  const applications = useApplications();
  const refresh = useRefreshControl();
  const [tab, setTab] = useState("runs");
  useEffect(() => {
    const interval = window.setInterval(() => {
      void refresh().catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [refresh]);
  const applicationId = applications.items[0]?.id;
  const selected = useApplicationQuery(APPLICATION_QUERY, applicationId ?? "", !applicationId);
  const application =
    selected.application ?? applications.items.find((item) => item.id === applicationId);
  return (
    <DataLayout name="workflow-control" fullWidth title={intl.formatMessage(messages.title)}>
      <div className={styles.content}>
        {applications.error && (
          <ErrorState
            description={applications.error.message}
            testId="workflow-control-applications-error"
          />
        )}
        {selected.error && (
          <ErrorState description={selected.error.message} testId="workflow-control-error" />
        )}
        {!application ? (
          applications.loading ? null : (
            <EmptyState title={intl.formatMessage(messages.noApplications)} />
          )
        ) : (
          <div className={styles.tabGroup}>
            <Tabs
              type="card"
              className={styles.tabs}
              activeKey={tab}
              onChange={setTab}
              items={(["runs", "queues", "executors", "definitions"] as const).map((key) => ({
                key,
                label: intl.formatMessage(messages[key]),
              }))}
            />
            <div key={`${application.id}:${tab}`} className={styles.list}>
              {tab === "runs" && <RunList applicationId={application.id} />}
              {tab === "queues" && <QueueList applicationId={application.id} />}
              {tab === "executors" && <ExecutorList application={application} />}
              {tab === "definitions" && <DefinitionList applicationId={application.id} />}
            </div>
          </div>
        )}
      </div>
    </DataLayout>
  );
}
