import { sql, type SQL } from "drizzle-orm";
import { BaseRepository } from "./BaseRepository.js";
import type { ConductorCommandInput } from "../api/websocket/conductorWebSocketGateway.js";
import type {
  ConductorMessageType,
  ExecutorResponse,
} from "../api/websocket/conductorWebSocketProtocol.js";

export interface Candidate {
  id: string;
  owner_node_id: string;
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
export class ControlRepository extends BaseRepository {
  private async rows<T>(query: SQL): Promise<T[]> {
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
  async setOwner(applicationId: string, incarnationId: string, owner: string) {
    await this.connection.execute(
      sql`UPDATE workflow_control.executor SET owner_node_id=${owner} WHERE application_id=${applicationId} AND id=${incarnationId}`,
    );
  }
  async candidates(applicationId: string, version: string) {
    return this.rows<Candidate>(
      sql`SELECT e.id,e.owner_node_id FROM workflow_control.executor e JOIN workflow_control.application a ON a.id=e.application_id JOIN workflow_control.control_node n ON n.id=e.owner_node_id WHERE a.id=${applicationId} AND a.enabled AND e.state='CONNECTED' AND e.retired_at IS NULL AND n.expires_at>clock_timestamp() AND e.last_heartbeat_at>clock_timestamp()-make_interval(secs=>a.executor_timeout_seconds) AND e.application_version=${version} ORDER BY e.last_heartbeat_at DESC,e.id LIMIT 200`,
    );
  }
  async owned(applicationId: string, incarnationId: string, owner: string) {
    return (
      await this.rows<Candidate>(
        sql`SELECT e.id,e.owner_node_id FROM workflow_control.executor e JOIN workflow_control.application a ON a.id=e.application_id JOIN workflow_control.control_node n ON n.id=e.owner_node_id WHERE a.id=${applicationId} AND a.enabled AND e.id=${incarnationId} AND e.owner_node_id=${owner} AND e.state='CONNECTED' AND e.retired_at IS NULL AND n.expires_at>clock_timestamp()`,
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
    if (completed) {
      await this.connection.execute(
        sql`SELECT pg_notify(${responseChannel(completed.requester_node_id)},${id})`,
      );
    }
  }
  async removeRequest(id: string) {
    await this.connection.execute(
      sql`DELETE FROM workflow_control.transport_request WHERE id=${id}`,
    );
  }
  async expire() {
    // Threshold via now(): the volatile clock_timestamp() cannot be an index condition, and then
    // the query scans the whole deadline index, checking the filter on each row.
    await this.connection.execute(sql`WITH expired AS (
      SELECT id FROM workflow_control.transport_request WHERE deadline<now()
      ORDER BY deadline LIMIT 500) DELETE FROM workflow_control.transport_request r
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
   * attempt; the limit is applied after this check so that unavailable versions do not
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
}

export function responseChannel(nodeId: string): string {
  return `wfc_response_${nodeId.replaceAll("-", "")}`;
}
