import type { AuthRealm } from "../auth/AuthScope.js";
import type { Database } from "../infrastructure/db/database.js";
import type { authDelivery, Verification } from "../repositories/models/auth.js";

export type DeliveryPurpose = (typeof authDelivery.$inferSelect)["purpose"];

export interface AuthDeliveryRequest {
  realm: AuthRealm;
  purpose: DeliveryPurpose;
  locale: string;
  recipient: string;
  verification: Pick<Verification, "realmId" | "id" | "expiresAt">;
  /** In-memory only. A URL, one-time code or operator verification ticket. */
  secret: string;
}

export interface AuthDeliveryPort {
  available(realm: AuthRealm, channel: "email" | "sms"): Promise<boolean>;
  /** Must use the transaction that stored the proof. Dispatch runs after commit. */
  enqueue(tx: Database, request: AuthDeliveryRequest): Promise<void>;
}
