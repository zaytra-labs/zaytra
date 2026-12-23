import { Inject, Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { serviceHasRole } from "@zaytra/service-config";
import { AppInstallationReceiverTokenStore } from "../control-plane/AppInstallationReceiverTokenStore.js";
import { receiverLeaseExpiring } from "./AppsHttpMetrics.js";

/** A retiring token's end is signalled once, about a day ahead (the job runs hourly). */
const LEASE_EXPIRY_NOTICE_MS = 24 * 60 * 60_000;
const SIGNAL_INTERVAL_MS = 60 * 60_000;

@Injectable()
export class ReceiverTokenMaintenanceScheduler {
  private readonly logger = new Logger(ReceiverTokenMaintenanceScheduler.name);
  constructor(
    @Inject(AppInstallationReceiverTokenStore)
    private readonly tokens: AppInstallationReceiverTokenStore,
  ) {}
  @Cron("0 0 3 * * *")
  async purgeExpiredTokens() {
    if (serviceHasRole("apps", "scheduler")) {
      await this.tokens.purgeExpired();
    }
  }
  /**
   * Receiver lease expiry signal. The token state itself is the durable fact (Admin shows it in
   * the receiver endpoint descriptor); the metric and log only deliver the signal, labelled by App
   * code without installation identifiers.
   */
  @Cron("0 15 * * * *")
  async signalExpiringLeases() {
    if (!serviceHasRole("apps", "scheduler")) {
      return;
    }
    for (const token of await this.tokens.retiringBetween(
      LEASE_EXPIRY_NOTICE_MS - SIGNAL_INTERVAL_MS,
      LEASE_EXPIRY_NOTICE_MS,
    )) {
      receiverLeaseExpiring.add(1, { appCode: token.appCode });
      this.logger.warn({ appCode: token.appCode }, "APP_RECEIVER_LEASE_EXPIRING");
    }
  }
}
