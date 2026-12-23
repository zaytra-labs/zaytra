# Security signals: on-call runbook

Load [security-alerts.yml](security-alerts.yml) and
[security-history-alerts.yml](security-history-alerts.yml) into the Prometheus-compatible system
that receives the runtime metrics. Zaytra does not deliver notifications: the operator connects the
receivers.

## Before production

- Name a primary and a secondary on-call engineer, a security owner and a contact for each.
- Route `critical` to the primary at any hour. Escalate to the secondary after 15 minutes without an
  acknowledgement and to the security owner after 30 minutes. Handle `warning` on the next working
  day.
- Run the alert system outside the monitored cluster, and add a heartbeat that reports when the
  alert system itself stops.
- Send a test of each alert and record the time of delivery and of acknowledgement.

## Signals

| Alert                                                     | Collected       | Freshness limit | First responder | Meaning                                                       |
| --------------------------------------------------------- | --------------- | --------------- | --------------- | ------------------------------------------------------------- |
| `ZaytraIamAuditLost`                                      | On each record  | 5 minutes       | Primary         | IAM could not store evidence and refused the operation        |
| `ZaytraIamRevocationUnrecorded`                           | On each record  | 5 minutes       | Primary         | Access was revoked, and the journal has no record of it       |
| `ZaytraIamAuditMetricsMissing`                            | On each scrape  | 5 minutes       | Primary         | The state of the journal is unknown                           |
| `ZaytraAuditDeliveryFailed`, `…Delayed`                   | Every 5 minutes | 15 minutes      | Primary         | Facts about completed commands have not reached Audit         |
| `ZaytraEventsHealthMissing`                               | Every 5 minutes | 15 minutes      | Primary         | The delay of delivery is unknown                              |
| `ZaytraEventDispatchStalled`                              | Every 5 minutes | 15 minutes      | Primary         | Delivery of a scope has stopped                               |
| `ZaytraEventDeliveryDelayed`, `ZaytraEventOutcomeUnknown` | Every 5 minutes | 15 minutes      | Primary         | Subscribers are slow or their outcome is unknown              |
| `ZaytraEventDeliverySlow`                                 | Every 5 minutes | 15 minutes      | Primary         | Handlers run for over 15 minutes or delivery windows are full |
| `ZaytraRuntimeNotReady`                                   | On each scrape  | 5 minutes       | Primary         | A process does not accept work                                |
| `ZaytraHistory*`                                          | Daily           | 28 hours        | Security owner  | The protected archive is incomplete, late or not confirmed    |

## Response

1. Acknowledge the alert. Record the detection time, the acknowledgement time and the last good
   sample. A missing metric means lost visibility, not a healthy system.
2. Check that the Audit service and its database are available. Check the logs of the IAM runtime
   for `Audit receipt failed` and `Reconcile a revocation`. Logs contain attempt identifiers, not
   personal data. Do not copy database rows into the incident.
3. Restore the service. Never bypass the journal to unblock a sign-in: IAM refuses operations
   without evidence on purpose.
4. For failed Audit facts, the Events owner repeats their delivery with
   `public.redeliver_audit_fact`, using the original scope and ID and the incident reason. Then
   check that `zaytra_events_audit_failed` returns to zero.
5. Reconcile the affected interval as described in the
   [security history guide](../security-history/README.md). For an unrecorded revocation, store its
   attempt identifier, time and scope in the incident.
6. Close the incident only with a good sample after the recovery and a complete reconciliation
   report. The absence of new alerts is not enough.

Alerts and labels must never contain user, organization or session identifiers.
