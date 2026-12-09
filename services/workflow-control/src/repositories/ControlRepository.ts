import { sql, type SQL } from "drizzle-orm";
import { BaseRepository } from "./BaseRepository.js";
import type { ConductorCommandInput } from "../api/websocket/conductorWebSocketGateway.js";
import type {
  ConductorMessageType,
  ExecutorResponse,
} from "../api/websocket/conductorWebSocketProtocol.js";

export interface Candidate {
  id: string;
  executor_id: string;
  application_version: string;
  owner_node_id: string;
  name: string;
}
export interface TransportRequest {
  id: string;
  application_id: string;
  command: ConductorCommandInput<ConductorMessageType>;
  executor_incarnation_id: string;
  owner_node_id: string;
  requester_node_id: string;
  response: ExecutorResponse | null;
  error: string | null;
  completed: boolean;
  deadline: string;
}
export interface Policy {
  application_id: string;
  retention_seconds: number | null;
  retention_batch_size: number;
  workflow_timeout_seconds: number | null;
  interval_seconds: number;
  alert_pending_threshold: number | null;
  target_queue_depth: number | null;
  min_executors: number;
  max_executors: number;
  observation: Record<string, unknown>;
  application_name?: string;
  system_schema?: string;
}
export class ControlRepository extends BaseRepository {
  async rows<T>(query: SQL): Promise<T[]> {
    return (await this.connection.execute(query)).rows as unknown as T[];
  }
  async node(id: string, leaseMs = 15_000) {
    await this.connection.execute(
      sql`INSERT INTO workflow_control.control_node(id,expires_at) VALUES (${id},clock_timestamp()+${leaseMs}*interval '1 millisecond') ON CONFLICT(id) DO UPDATE SET expires_at=excluded.expires_at`,
    );
  }
  async stopNode(id: string) {
    await this.connection.execute(
      sql`UPDATE workflow_control.control_node SET expires_at=clock_timestamp() WHERE id=${id}`,
    );
  }
  async credential(applicationId: string, id: string, digest: string) {
    await this.connection.execute(
      sql`INSERT INTO workflow_control.credential(id,application_id,digest) VALUES (${id},${applicationId},${digest}) ON CONFLICT(digest) DO NOTHING`,
    );
  }
  async authorize(name: string, digest: string) {
    const credential = await this.authenticate(name, digest);
    return credential?.enabled ? credential.id : null;
  }
  async authenticate(name: string, digest: string) {
    return (
      (
        await this.rows<{ id: string; enabled: boolean }>(
          sql`SELECT a.id,a.enabled FROM workflow_control.application a JOIN workflow_control.credential c ON c.application_id=a.id WHERE a.name=${name} AND c.digest=${digest} AND c.revoked_at IS NULL`,
        )
      )[0] ?? null
    );
  }
  async revoke(applicationId: string, id: string) {
    await this.connection.execute(
      sql`UPDATE workflow_control.credential SET revoked_at=clock_timestamp() WHERE application_id=${applicationId} AND id=${id} AND revoked_at IS NULL`,
    );
  }
  async credentials(applicationId: string) {
    return this.rows(
      sql`SELECT id,created_at,revoked_at FROM workflow_control.credential WHERE application_id=${applicationId} ORDER BY created_at`,
    );
  }
  async setOwner(applicationId: string, incarnationId: string, owner: string) {
    await this.connection.execute(
      sql`UPDATE workflow_control.executor SET owner_node_id=${owner} WHERE application_id=${applicationId} AND id=${incarnationId}`,
    );
  }
  async candidates(applicationId: string, version?: string) {
    return this.rows<Candidate>(
      sql`SELECT e.id,e.executor_id,e.application_version,e.owner_node_id,a.name FROM workflow_control.executor e JOIN workflow_control.application a ON a.id=e.application_id JOIN workflow_control.control_node n ON n.id=e.owner_node_id WHERE a.id=${applicationId} AND a.enabled AND e.state='CONNECTED' AND e.retired_at IS NULL AND n.expires_at>clock_timestamp() AND e.last_heartbeat_at>clock_timestamp()-make_interval(secs=>a.executor_timeout_seconds) ${version === undefined ? sql`` : sql`AND e.application_version=${version}`} ORDER BY e.last_heartbeat_at DESC,e.id LIMIT 200`,
    );
  }
  async owned(applicationId: string, incarnationId: string, owner: string) {
    return (
      await this.rows<Candidate>(
        sql`SELECT e.id,e.executor_id,e.application_version,e.owner_node_id,a.name FROM workflow_control.executor e JOIN workflow_control.application a ON a.id=e.application_id JOIN workflow_control.control_node n ON n.id=e.owner_node_id WHERE a.id=${applicationId} AND a.enabled AND e.id=${incarnationId} AND e.owner_node_id=${owner} AND e.state='CONNECTED' AND e.retired_at IS NULL AND n.expires_at>clock_timestamp()`,
      )
    )[0];
  }
  async openRequest(input: {
    id: string;
    applicationId: string;
    command: ConductorCommandInput<ConductorMessageType>;
    candidate: Candidate;
    requesterNodeId: string;
    timeoutMs: number;
  }) {
    await this.connection.execute(sql`INSERT INTO workflow_control.transport_request
      (id,application_id,command,executor_incarnation_id,owner_node_id,requester_node_id,deadline)
      VALUES (${input.id},${input.applicationId},${JSON.stringify(input.command)}::jsonb,
      ${input.candidate.id},${input.candidate.owner_node_id},${input.requesterNodeId},
      clock_timestamp()+${input.timeoutMs}*interval '1 millisecond')`);
    // NOTIFY does not keep a queue and is not replayed after the listener reconnects.
    await this.connection.execute(
      sql`SELECT pg_notify(${`wfc_${input.candidate.owner_node_id.replaceAll("-", "")}`},${input.id})`,
    );
  }
  async takeRequest(id: string, nodeId: string) {
    return (
      await this.rows<TransportRequest>(sql`UPDATE workflow_control.transport_request SET taken=true
      WHERE id=${id} AND owner_node_id=${nodeId} AND NOT taken AND deadline>clock_timestamp() RETURNING *`)
    )[0];
  }
  async requestResult(id: string) {
    return (
      await this.rows<Pick<TransportRequest, "completed" | "error" | "response">>(
        sql`SELECT completed,error,response FROM workflow_control.transport_request WHERE id=${id}`,
      )
    )[0];
  }
  async completeRequest(id: string, response: ExecutorResponse | null, error: string | null) {
    const [completed] = await this.rows<{ requester_node_id: string }>(sql`
      UPDATE workflow_control.transport_request SET completed=true,
        response=${JSON.stringify(response)}::jsonb,error=${error}
      WHERE id=${id} AND NOT completed AND deadline>clock_timestamp()
      RETURNING requester_node_id`);
    if (completed)
      await this.connection.execute(
        sql`SELECT pg_notify(${responseChannel(completed.requester_node_id)},${id})`,
      );
  }
  async removeRequest(id: string) {
    await this.connection.execute(
      sql`DELETE FROM workflow_control.transport_request WHERE id=${id}`,
    );
  }
  async auditAttempt(input: {
    id: string;
    applicationId: string;
    actor: string;
    command: object;
    comment?: string;
    projectId?: string;
  }) {
    await this.connection
      .execute(sql`INSERT INTO workflow_control.request_audit(id,application_id,actor,command,comment,project_id)
      VALUES (${input.id},${input.applicationId},${input.actor},${JSON.stringify(input.command)}::jsonb,${input.comment ?? null},${input.projectId ?? null})`);
  }
  async auditResult(id: string, response: object | null, error: string | null) {
    await this.connection
      .execute(sql`UPDATE workflow_control.request_audit SET response=${JSON.stringify(response)}::jsonb,
      transport_error=${error},finished_at=clock_timestamp() WHERE id=${id} AND finished_at IS NULL`);
  }
  async history(applicationId: string, after = "", limit = 100) {
    return this.rows(
      sql`SELECT * FROM workflow_control.request_audit WHERE application_id=${applicationId} AND id::text>${after} ORDER BY id LIMIT ${limit}`,
    );
  }
  async expire() {
    // Threshold via now(): the volatile clock_timestamp() cannot be an index condition, and then
    // the query scans the whole deadline/created_at index, checking the filter on each row.
    await this.connection.execute(sql`WITH expired AS (
      SELECT id FROM workflow_control.transport_request WHERE deadline<now()
      ORDER BY deadline LIMIT 500) DELETE FROM workflow_control.transport_request r
      USING expired WHERE r.id=expired.id`);
    await this.connection.execute(sql`WITH expired AS (
      SELECT id FROM workflow_control.request_audit
      WHERE created_at<now()-interval '30 days'
      ORDER BY created_at LIMIT 500) DELETE FROM workflow_control.request_audit r
      USING expired WHERE r.id=expired.id`);
    await this.connection.execute(sql`UPDATE workflow_control.executor e SET state='DISCONNECTED',
      disconnected_at=coalesce(disconnected_at,last_heartbeat_at) WHERE state='CONNECTED' AND retired_at IS NULL AND
      (NOT EXISTS(SELECT 1 FROM workflow_control.control_node n WHERE n.id=e.owner_node_id AND n.expires_at>clock_timestamp())
      OR last_heartbeat_at<clock_timestamp()-(SELECT make_interval(secs=>a.executor_timeout_seconds) FROM workflow_control.application a WHERE a.id=e.application_id))`);
    await this.connection
      .execute(sql`UPDATE workflow_control.executor e SET state='DEAD' FROM workflow_control.application a
      WHERE a.id=e.application_id AND a.enabled AND e.state='DISCONNECTED' AND e.retired_at IS NULL
      AND coalesce(e.disconnected_at,e.last_heartbeat_at)<clock_timestamp()-make_interval(secs=>a.executor_timeout_seconds)`);
  }
  /**
   * Dead incarnations for which a healthy recipient of the same application and version already
   * exists. Without a recipient the incarnation waits for the next selection without a separate
   * attempt and audit; the limit is applied after this check so that unavailable versions do not
   * crowd out ready ones.
   */
  async deadCandidates() {
    return this.rows<{
      application_id: string;
      id: string;
    }>(sql`
      SELECT e.application_id,e.id FROM workflow_control.executor e
      JOIN workflow_control.application a ON a.id=e.application_id WHERE a.enabled AND e.retired_at IS NULL AND e.state='DEAD'
      AND EXISTS (
        SELECT 1 FROM workflow_control.executor healthy
        JOIN workflow_control.control_node n ON n.id=healthy.owner_node_id
        WHERE healthy.application_id=e.application_id
          AND healthy.application_version=e.application_version
          AND healthy.state='CONNECTED' AND healthy.retired_at IS NULL
          AND n.expires_at>clock_timestamp()
          AND healthy.last_heartbeat_at>clock_timestamp()-make_interval(secs=>a.executor_timeout_seconds)
      )
      ORDER BY e.disconnected_at LIMIT 200`);
  }
  async isDead(applicationId: string, id: string) {
    return (
      (
        await this
          .rows(sql`SELECT id FROM workflow_control.executor WHERE application_id=${applicationId} AND id=${id}
      AND state='DEAD' AND retired_at IS NULL`)
      ).length > 0
    );
  }
  async policy(applicationId: string) {
    return (
      (
        await this.rows<Policy>(
          sql`SELECT * FROM workflow_control.application_policy WHERE application_id=${applicationId}`,
        )
      )[0] ?? null
    );
  }
  async setPolicy(applicationId: string, p: Omit<Policy, "application_id" | "observation">) {
    await this.connection.execute(
      sql`INSERT INTO workflow_control.application_policy(application_id,retention_seconds,retention_batch_size,workflow_timeout_seconds,interval_seconds,alert_pending_threshold,target_queue_depth,min_executors,max_executors) VALUES (${applicationId},${p.retention_seconds},${p.retention_batch_size},${p.workflow_timeout_seconds},${p.interval_seconds},${p.alert_pending_threshold},${p.target_queue_depth},${p.min_executors},${p.max_executors}) ON CONFLICT(application_id) DO UPDATE SET retention_seconds=excluded.retention_seconds,retention_batch_size=excluded.retention_batch_size,workflow_timeout_seconds=excluded.workflow_timeout_seconds,interval_seconds=excluded.interval_seconds,alert_pending_threshold=excluded.alert_pending_threshold,target_queue_depth=excluded.target_queue_depth,min_executors=excluded.min_executors,max_executors=excluded.max_executors`,
    );
  }
  async ensurePolicy(applicationId: string, retentionSeconds: number, retentionBatchSize: number) {
    await this.connection.execute(sql`
      INSERT INTO workflow_control.application_policy(
        application_id,retention_seconds,retention_batch_size,workflow_timeout_seconds,
        interval_seconds,alert_pending_threshold,target_queue_depth,min_executors,max_executors)
      VALUES (${applicationId},${retentionSeconds},${retentionBatchSize},NULL,300,NULL,NULL,1,10)
      ON CONFLICT(application_id) DO NOTHING`);
  }
  async duePolicies() {
    return this.rows<Policy>(
      sql`UPDATE workflow_control.application_policy p SET next_run_at=clock_timestamp()+make_interval(secs=>interval_seconds) FROM (SELECT p.application_id FROM workflow_control.application_policy p JOIN workflow_control.application a ON a.id=p.application_id WHERE a.enabled AND next_run_at<=clock_timestamp() LIMIT 50 FOR UPDATE OF p SKIP LOCKED) d WHERE p.application_id=d.application_id RETURNING p.*,(SELECT a.name FROM workflow_control.application a WHERE a.id=p.application_id) application_name,(SELECT a.system_schema FROM workflow_control.application a WHERE a.id=p.application_id) system_schema`,
    );
  }
  async observePolicy(id: string, observation: Record<string, unknown>) {
    await this.connection.execute(
      sql`UPDATE workflow_control.application_policy SET observation=${JSON.stringify(observation)}::jsonb WHERE application_id=${id}`,
    );
  }
  async metrics() {
    return this.rows<{ name: string; state: string; count: number }>(sql`SELECT a.name,
      CASE WHEN d.finished_at IS NULL THEN 'NO_OBSERVED_RESULT' WHEN d.transport_error IS NOT NULL THEN 'TRANSPORT_ERROR' ELSE 'RESPONSE' END AS state,
      count(*)::int AS count FROM workflow_control.request_audit d JOIN workflow_control.application a ON a.id=d.application_id GROUP BY a.name,state`);
  }
}

export function responseChannel(nodeId: string): string {
  return `wfc_response_${nodeId.replaceAll("-", "")}`;
}
