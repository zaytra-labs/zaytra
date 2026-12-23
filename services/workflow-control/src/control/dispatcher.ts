import { validateRecoveryCommand } from "../api/websocket/protocolValidation.js";
import type { Repository } from "../repositories/Repository.js";
import { listenToPostgresChannel } from "@zaytra/cache";
import type { ConductorWebSocketConnection } from "../api/websocket/conductorWebSocketApi.js";
import type { ConductorWebSocketGateway } from "../api/websocket/conductorWebSocketGateway.js";
import { createHash } from "node:crypto";

/** Notifications are addressed to a single process; after a restart, requests are not re-read. */
export class Dispatcher {
  private readonly active = new Set<Promise<void>>();
  private unlisten?: () => Promise<void>;
  private closed = false;
  constructor(
    private readonly repository: Repository,
    private readonly gateway: ConductorWebSocketGateway,
    private readonly nodeId: string,
    private readonly connection: (id: string) => ConductorWebSocketConnection | undefined,
    private readonly warn: (message: string) => void,
  ) {}
  async initialize() {
    const listener = await listenToPostgresChannel(
      this.repository.listenerClient,
      `wfc_${this.nodeId.replaceAll("-", "")}`,
      (id) => {
        if (this.closed || !/^[0-9a-f-]{36}$/.test(id)) {
          return;
        }
        // An excess notification does not get into the queue: the request completes by its
        // deadline.
        if (this.active.size >= 32) {
          return;
        }
        const task = this.execute(id).catch((cause) => this.warn(`Transport: ${String(cause)}`));
        this.active.add(task);
        void task.finally(() => this.active.delete(task));
      },
      (error) => this.warn(`PostgreSQL listener: ${String(error)}`),
    );
    this.unlisten = listener.unlisten;
  }
  async drain() {
    this.closed = true;
    await this.unlisten?.();
    await Promise.allSettled(this.active);
  }
  private async execute(id: string) {
    const row = await this.repository.control.takeRequest(id, this.nodeId);
    if (!row) {
      return;
    }
    try {
      const target = await this.repository.control.owned(
        row.application_id,
        row.executor_incarnation_id,
        this.nodeId,
      );
      const connection = this.connection(row.executor_incarnation_id);
      const remaining = new Date(row.deadline).getTime() - Date.now();
      if (!target || !connection || remaining <= 0) {
        throw new Error("STALE_CONNECTION_OR_DEADLINE");
      }
      const authorized = await this.repository.control.authorize(
        connection.appName,
        createHash("sha256").update(connection.conductorKey).digest("hex"),
      );
      if (authorized !== row.application_id) {
        throw new Error("APPLICATION_CREDENTIAL_REJECTED");
      }
      validateRecoveryCommand(row.command);
      const response = await this.gateway.request(connection, row.command, remaining);
      await this.repository.control.completeRequest(id, response, null);
    } catch (cause) {
      await this.repository.control.completeRequest(
        id,
        null,
        cause instanceof Error ? cause.message : "TRANSPORT_ERROR",
      );
    }
  }
}
