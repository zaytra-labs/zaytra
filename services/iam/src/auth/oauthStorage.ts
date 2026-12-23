import { and, eq, isNull, sql } from "drizzle-orm";
import { exchangeRequest } from "./exchangeContext.js";
import { iamTransactions, type Database } from "../infrastructure/db/database.js";
import { applicationOauthClient as client } from "../repositories/models/index.js";
import { OAuthClientSecretCodec } from "../services/OAuthClientSecretCodec.js";
import type { AuthRealm } from "./AuthScope.js";

const codec = new OAuthClientSecretCodec();

export function clientSecretStorage(db: Database, realm: AuthRealm) {
  return {
    hash: (secret: string) => codec.hash(secret),
    async verify(secret: string, stored: string) {
      const request = exchangeRequest(realm.id);
      if (!request) {
        return false;
      }
      const [current] = await iamTransactions(db)
        .getConnection()
        .select({
          clientSecretHash: client.clientSecret,
          previousClientSecretHash: client.previousClientSecret,
          previousSecretActive: sql<boolean>`coalesce(${client.previousClientSecretExpiresAt} > clock_timestamp(), false)`,
        })
        .from(client)
        .where(
          and(
            eq(client.realmId, realm.id),
            eq(client.clientId, request.clientId),
            eq(client.revision, request.clientRevision),
            eq(client.disabled, false),
            isNull(client.deletedAt),
            eq(client.clientSecret, stored),
          ),
        );
      return (
        !!current &&
        codec.match(secret, current) === (request.previousSecret ? "previous" : "current")
      );
    },
  };
}
