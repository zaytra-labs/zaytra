import { randomUUID } from "node:crypto";
import { Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { InjectBroker, ServiceBroker } from "@zaytra/service-runtime";
import { serviceHasRole } from "@zaytra/service-config";
import { Kernel } from "./kernel/Kernel.js";
import { recordDispatchHealth } from "./observability/EventDispatchMetrics.js";
import { startDispatchCoordinator } from "./workflows/EventDispatchCoordinator.js";

/**
 * A safety net only: `emit`, `settlePage` and `dispatchFollowUp` start the coordinator themselves,
 * so discovery covers failed coordinators and owner recovery, not delivery latency.
 */
const DISCOVERY_INTERVAL_MS = 30_000;

/**
 * Discovers work every 30 seconds: scopes with `claimed` rows (owner recovery even
 * without new events) or with `pending` rows while their delivery window has room.
 */
@Injectable()
export class DispatchScheduler implements OnModuleInit {
  private readonly logger = new Logger(DispatchScheduler.name);
  /**
   * Discovery was measured twice as often as its interval on a process with one scheduler role.
   * The instance id in the start and tick logs shows whether two schedulers run in one process.
   */
  private readonly instanceId = randomUUID();
  private discovering = false;
  /** Last reported DLQ count; zero at start, so rows present at startup are reported once. */
  private reportedOutcomeUnknownDeadLetters = 0;

  constructor(@InjectBroker("events") private readonly broker: ServiceBroker) {}

  onModuleInit(): void {
    if (serviceHasRole("events", "scheduler")) {
      this.logger.log(
        { instanceId: this.instanceId, pid: process.pid, intervalMs: DISCOVERY_INTERVAL_MS },
        "Event dispatch discovery scheduler started",
      );
      // The first interval ends in five minutes; until then alerts would report a missing snapshot.
      void this.collectHealth();
    }
  }

  @Interval(DISCOVERY_INTERVAL_MS)
  async enqueueCoordinators(): Promise<void> {
    if (!serviceHasRole("events", "scheduler") || !Kernel.isInitialized() || this.discovering) {
      return;
    }
    this.discovering = true;
    try {
      const tick = Math.floor(Date.now() / DISCOVERY_INTERVAL_MS);
      this.logger.debug(
        { instanceId: this.instanceId, pid: process.pid, tick },
        "Event dispatch discovery tick",
      );
      const scopes = await Kernel.getInstance().repository.listScopesForDispatch();
      for (const scope of scopes) {
        try {
          await startDispatchCoordinator(this.broker, {
            scope,
            workflowId: `events:dispatch:${scope.scopeType}:${scope.scopeId}:tick:${tick}`,
            idempotency: {
              source: "content",
              organizationId: scope.scopeType === "organization" ? scope.scopeId : undefined,
              resourceId: scope.scopeId,
              operation: "dispatch",
              content: { scope },
            },
          });
        } catch (error) {
          this.logger.warn({ scope, error }, "Failed to enqueue event dispatch coordinator");
        }
      }
    } catch (error) {
      this.logger.error({ error }, "Event dispatch discovery failed");
    } finally {
      this.discovering = false;
    }
  }

  /** Every five minutes: the snapshot feeds alerts whose own thresholds are five minutes. */
  @Interval(300_000)
  async collectHealth(): Promise<void> {
    if (!serviceHasRole("events", "scheduler") || !Kernel.isInitialized()) {
      return;
    }
    try {
      const health = await Kernel.getInstance().repository.readDispatchHealth();
      recordDispatchHealth(health);
      if (health.auditFailed || health.auditOldestPendingSeconds > 300) {
        this.logger.warn(health, "Unconfirmed Audit deliveries require attention");
      }
      if (health.staleClaimed > 0) {
        // A page repeats a step, was cancelled or broke in the engine; the affected scope stalls.
        this.logger.error(health, "Event dispatch pages hold claimed events for over 5 minutes");
      }
      if (health.staleDispatching > 0 || health.scopesWithFullWindow > 0) {
        this.logger.warn(health, "Event deliveries are slow or delivery windows are full");
      }
      // Deliveries whose handler outcome is unknown reach the DLQ without any other signal; the
      // count covers the DLQ retention, so only growth is reported, once per new batch of rows.
      if (health.outcomeUnknownDeadLetters > this.reportedOutcomeUnknownDeadLetters) {
        this.logger.error(
          {
            outcomeUnknownDeadLetters: health.outcomeUnknownDeadLetters,
            added: health.outcomeUnknownDeadLetters - this.reportedOutcomeUnknownDeadLetters,
          },
          "EVENT_DELIVERY_OUTCOME_UNKNOWN dead letters appeared",
        );
      }
      this.reportedOutcomeUnknownDeadLetters = health.outcomeUnknownDeadLetters;
    } catch (error) {
      this.logger.warn({ error }, "Event dispatch health collection failed");
    }
  }
}
