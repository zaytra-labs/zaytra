import { fromEpochMilliseconds, pgInstant, instantParam } from "@zaytra/drizzle-query";
import { KernelError } from "@zaytra/service-runtime";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { AppsCipher } from "./AppsCipher.js";
import { Repository } from "../repositories/Repository.js";
import { AppsCapabilityErrorCodes } from "@zaytra/broker-contracts";
import { appsHttpConfiguration } from "../http-ingress/AppsHttpIngressConfiguration.js";
import { AppHttpHostError } from "../http-ingress/AppHttpHostError.js";
interface ReceiverToken extends Record<string, unknown> {
  id: string;
  token_hint: string;
  status: "ACTIVE" | "RETIRING" | "REVOKED";
  endpoint_confirmed_at: string | null;
  retire_at: string | null;
  max_url_valid_until: string | null;
}
/** Only verification decrypts the stored token, so only it reads the ciphertext. */
interface ReceiverTokenSecret extends Record<string, unknown> {
  id: string;
  ciphertext: string;
  status: "ACTIVE" | "RETIRING";
  retire_at: string | null;
}
/** Token facts the Admin descriptor is built from; never the token or its ciphertext. */
export interface ReceiverTokenFacts {
  id: string;
  status: "ACTIVE" | "RETIRING" | "REVOKED";
  tokenHint: string;
  endpointConfirmedAt: string | null;
  retireAt: string | null;
  maxUrlValidUntil: string | null;
}

export type ReceiverRotationBlockedReason = "ENDPOINT_NOT_CONFIRMED" | "PREVIOUS_TOKEN_RETIRING";

/** Safe Admin view of the receiver endpoint: state, leases and why the next rotation waits. */
export interface ReceiverEndpointDescriptor {
  tokenId: string;
  tokenHint: string;
  endpointConfirmed: boolean;
  /** Latest lease issued on the active token. */
  leaseValidUntil: string | null;
  retiring: {
    tokenHint: string;
    /** Null until the new endpoint is confirmed; then the moment old URLs stop working. */
    retireAt: string | null;
    leaseValidUntil: string | null;
  } | null;
  retiringUntil: string | null;
  rotationBlockedReason: ReceiverRotationBlockedReason | null;
  /** When a planned rotation becomes possible, if the retiring token has a known end. */
  rotationAvailableAt: string | null;
}

const iso = (value: string | null) => (value ? pgInstant(value) : null);

/**
 * Planned rotation keeps at most one retiring token: it waits until the new endpoint is confirmed
 * and the previous token's leases (plus grace) have ended.
 */
export function receiverEndpointDescriptor(
  rows: readonly ReceiverTokenFacts[],
): ReceiverEndpointDescriptor | null {
  const active = rows.find((row) => row.status === "ACTIVE");
  if (!active) {
    return null;
  }
  const retiring = rows.find((row) => row.status === "RETIRING") ?? null;
  let rotationBlockedReason: ReceiverRotationBlockedReason | null = null;
  if (!active.endpointConfirmedAt) {
    rotationBlockedReason = "ENDPOINT_NOT_CONFIRMED";
  } else if (retiring) {
    rotationBlockedReason = "PREVIOUS_TOKEN_RETIRING";
  }
  return {
    tokenId: active.id,
    tokenHint: active.tokenHint,
    endpointConfirmed: Boolean(active.endpointConfirmedAt),
    leaseValidUntil: iso(active.maxUrlValidUntil),
    retiring: retiring
      ? {
          tokenHint: retiring.tokenHint,
          retireAt: iso(retiring.retireAt),
          leaseValidUntil: iso(retiring.maxUrlValidUntil),
        }
      : null,
    retiringUntil: retiring ? iso(retiring.retireAt) : null,
    rotationBlockedReason,
    rotationAvailableAt:
      rotationBlockedReason === "PREVIOUS_TOKEN_RETIRING" && retiring
        ? iso(retiring.retireAt)
        : null,
  };
}

/** Result of an emergency revocation. */
export interface ReceiverTokenRevocation {
  tokenId: string;
  /** Latest lease that the revocation ended early; callbacks promised until then are lost. */
  brokenLeasesUntil: string | null;
}

@Injectable()
export class AppInstallationReceiverTokenStore {
  private readonly cipher = AppsCipher.fromEnvironment();
  constructor(@Inject(Repository) private readonly repository: Repository) {}
  private async lock(installationId: string, active = false) {
    const result = await this.repository.db.execute<{ status: string }>(
      sql`SELECT status FROM apps.app_installations WHERE id = ${installationId} FOR UPDATE`,
    );
    if (!result.rows[0] || (active && result.rows[0].status !== "ACTIVE")) {
      throw new KernelError("APP_HTTP_SURFACE_NOT_ACTIVE", "APP_HTTP_SURFACE_NOT_ACTIVE");
    }
  }
  private async rows(installationId: string) {
    return (
      await this.repository.db.execute<ReceiverToken>(
        sql`SELECT id, token_hint, status, endpoint_confirmed_at, retire_at, max_url_valid_until FROM apps.app_installation_receiver_tokens WHERE installation_id = ${installationId} AND status IN ('ACTIVE', 'RETIRING') ORDER BY status`,
      )
    ).rows;
  }
  private async secrets(installationId: string) {
    return (
      await this.repository.db.execute<ReceiverTokenSecret>(
        sql`SELECT id, ciphertext, status, retire_at FROM apps.app_installation_receiver_tokens WHERE installation_id = ${installationId} AND status IN ('ACTIVE', 'RETIRING')`,
      )
    ).rows;
  }
  async issue(installationId: string): Promise<string> {
    return this.repository.txManager.run(async () => {
      await this.lock(installationId);
      const current = (await this.rows(installationId)).find((token) => token.status === "ACTIVE");
      if (current) {
        return current.id;
      }
      const id = randomUUID();
      const token = randomBytes(32).toString("base64url");
      const ciphertext = this.encrypt(token, installationId, id);
      await this.repository.db.execute(
        sql`INSERT INTO apps.app_installation_receiver_tokens (id, installation_id, ciphertext, token_hint, status) VALUES (${id}, ${installationId}, ${ciphertext}, ${token.slice(-6)}, 'ACTIVE')`,
      );
      return id;
    });
  }
  async current(installationId: string) {
    const rows = await this.rows(installationId);
    const active = rows.find((token) => token.status === "ACTIVE");
    const retiring = rows.find((token) => token.status === "RETIRING");
    return {
      tokenId: active?.id ?? null,
      tokenHint: active?.token_hint ?? null,
      endpointConfirmed: Boolean(active?.endpoint_confirmed_at),
      retiringUntil: retiring?.retire_at ? pgInstant(retiring.retire_at) : null,
    };
  }
  /**
   * Emergency revocation after a compromise: every accepted token (active and retiring) stops
   * working now, regardless of leases, and a fresh active token is issued. Unlike a planned
   * rotation it breaks promised callback URLs, so the caller audits it and has the capability
   * owners reconcile the affected obligations.
   */
  async revokeCompromised(installationId: string): Promise<ReceiverTokenRevocation> {
    return this.repository.txManager.run(async () => {
      await this.lock(installationId, true);
      const now = fromEpochMilliseconds(Date.now());
      const broken = (await this.rows(installationId))
        .map((token) => (token.max_url_valid_until ? pgInstant(token.max_url_valid_until) : ""))
        .filter((until) => until > now);
      await this.repository.db.execute(
        sql`UPDATE apps.app_installation_receiver_tokens SET status = 'REVOKED', retire_at = NULL WHERE installation_id = ${installationId} AND status IN ('ACTIVE', 'RETIRING')`,
      );
      await this.purge(installationId);
      const tokenId = await this.issue(installationId);
      return {
        tokenId,
        brokenLeasesUntil: broken.sort().at(-1) ?? null,
      };
    });
  }
  async rotate(installationId: string): Promise<string> {
    return this.repository.txManager.run(async () => {
      await this.lock(installationId, true);
      await this.purge(installationId);
      const rows = await this.rows(installationId);
      const active = rows.find((token) => token.status === "ACTIVE");
      if (!active) {
        throw new KernelError("APP_HTTP_SURFACE_NOT_ACTIVE", "APP_HTTP_SURFACE_NOT_ACTIVE");
      }
      if (!active.endpoint_confirmed_at) {
        return active.id;
      }
      if (rows.some((token) => token.status === "RETIRING")) {
        throw new KernelError(
          "APP_RECEIVER_TOKEN_OVERLAP_ACTIVE",
          "APP_RECEIVER_TOKEN_OVERLAP_ACTIVE",
        );
      }
      await this.repository.db.execute(
        sql`UPDATE apps.app_installation_receiver_tokens SET status = 'RETIRING', retire_at = NULL WHERE id = ${active.id}`,
      );
      return this.issue(installationId);
    });
  }
  async confirmEndpoint(
    installationId: string,
    tokenId: string,
  ): Promise<"confirmed" | "superseded"> {
    return this.repository.txManager.run(async () => {
      await this.lock(installationId);
      const active = (await this.rows(installationId)).find((token) => token.status === "ACTIVE");
      if (!active || active.id !== tokenId) {
        return "superseded";
      }
      if (active.endpoint_confirmed_at) {
        return "confirmed";
      }
      const config = appsHttpConfiguration();
      await this.repository.db.execute(
        sql`UPDATE apps.app_installation_receiver_tokens SET endpoint_confirmed_at = now() WHERE id = ${tokenId}`,
      );
      await this.repository.db.execute(
        sql`UPDATE apps.app_installation_receiver_tokens SET retire_at = GREATEST(now() + ${config.receiver_token_overlap_ms} * interval '1 millisecond', max_url_valid_until + ${config.receiver_callback_grace_ms} * interval '1 millisecond') WHERE installation_id = ${installationId} AND status = 'RETIRING'`,
      );
      return "confirmed";
    });
  }
  // Locks only the ACTIVE token row, never the installation row, so leases of one installation do not
  // serialize on lifecycle locks. rotate (installation lock, then this row) flips the token to
  // RETIRING under the same row lock: a lease either commits max_url_valid_until first, and the
  // later confirmEndpoint retire_at sees it, or re-checks the row after rotate, finds it RETIRING
  // and retries on the new ACTIVE token. The installation row is read without a lock.
  async leaseActiveUrl(installationId: string, validUntil: string | null): Promise<string> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const active = (
        await this.repository.db.execute<Pick<ReceiverTokenSecret, "id" | "ciphertext">>(
          validUntil
            ? sql`UPDATE apps.app_installation_receiver_tokens t SET max_url_valid_until = GREATEST(t.max_url_valid_until, ${instantParam(validUntil)}) FROM apps.app_installations i WHERE i.id = t.installation_id AND i.status IN ('ACTIVE', 'UPDATING', 'UPDATE_FAILED', 'SUSPENDING', 'UNINSTALLING') AND t.installation_id = ${installationId} AND t.status = 'ACTIVE' RETURNING t.id, t.ciphertext`
            : sql`SELECT t.id, t.ciphertext FROM apps.app_installation_receiver_tokens t JOIN apps.app_installations i ON i.id = t.installation_id WHERE i.status IN ('ACTIVE', 'UPDATING', 'UPDATE_FAILED', 'SUSPENDING', 'UNINSTALLING') AND t.installation_id = ${installationId} AND t.status = 'ACTIVE'`,
        )
      ).rows[0];
      if (active) {
        return this.decrypt(active.ciphertext, installationId, active.id);
      }
    }
    throw new AppHttpHostError(AppsCapabilityErrorCodes.httpSurfaceNotActive);
  }
  async verify(installationId: string, token: string): Promise<boolean> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      return false;
    }
    const rows = await this.secrets(installationId);
    const received = createHash("sha256").update(token).digest();
    let valid = 0;
    for (const status of ["ACTIVE", "RETIRING"] as const) {
      const row = rows.find((item) => item.status === status);
      const expected = row
        ? this.decrypt(row.ciphertext, installationId, row.id)
        : "absent-receiver-token";
      const equal = Number(
        timingSafeEqual(createHash("sha256").update(expected).digest(), received),
      );
      const live =
        row &&
        (row.status === "ACTIVE" ||
          row.retire_at === null ||
          pgInstant(row.retire_at) > fromEpochMilliseconds(Date.now()));
      valid |= equal & Number(Boolean(live));
    }
    return valid !== 0;
  }
  /**
   * Retiring tokens whose accepted period ends in (now + fromMs, now + toMs]: URLs issued on them
   * stop working soon, and a provider still delivering to them needs reconciliation instead.
   */
  async retiringBetween(fromMs: number, toMs: number): Promise<readonly { appCode: string }[]> {
    return (
      await this.repository.db.execute<{ appCode: string }>(
        sql`SELECT i.app_code AS "appCode" FROM apps.app_installation_receiver_tokens t JOIN apps.app_installations i ON i.id = t.installation_id WHERE t.status = 'RETIRING' AND t.retire_at > now() + ${fromMs} * interval '1 millisecond' AND t.retire_at <= now() + ${toMs} * interval '1 millisecond'`,
      )
    ).rows;
  }
  async revoke(installationId: string) {
    await this.repository.db.execute(
      sql`UPDATE apps.app_installation_receiver_tokens SET status = 'REVOKED', retire_at = NULL WHERE installation_id = ${installationId}`,
    );
  }
  async purge(installationId: string) {
    await this.repository.db.execute(
      sql`DELETE FROM apps.app_installation_receiver_tokens WHERE installation_id = ${installationId} AND (status = 'REVOKED' OR (status = 'RETIRING' AND retire_at <= now()))`,
    );
  }
  async purgeExpired() {
    const installations = (
      await this.repository.db.execute<{ installation_id: string }>(
        sql`SELECT DISTINCT installation_id FROM apps.app_installation_receiver_tokens WHERE status = 'REVOKED' OR (status = 'RETIRING' AND retire_at <= now())`,
      )
    ).rows;
    for (const row of installations) {
      await this.repository.txManager.run(async () => {
        await this.lock(row.installation_id);
        await this.purge(row.installation_id);
      });
    }
  }
  private encrypt(value: string, installationId: string, tokenId: string) {
    return this.cipher.seal("receiver-token", value, [installationId, tokenId]);
  }
  private decrypt(value: string, installationId: string, tokenId: string) {
    return this.cipher.open("receiver-token", value, [installationId, tokenId]);
  }
}
