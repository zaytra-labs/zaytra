import type { AuthDeliveryPort } from "../../services/AuthDeliveryPort.js";
import { randomBytes } from "node:crypto";
import { AuthRealmFactory, type AuthRealmFactoryOptions } from "../../auth/AuthRealmFactory.js";
import { iamTransactions, type Database } from "../../infrastructure/db/database.js";
import { ApplicationAuthLiveStateInvalidationBus } from "../../events/application-auth/index.js";
import { ApplicationAuthConfigurationRepository } from "../../repositories/ApplicationAuthConfigurationRepository.js";
import {
  ApplicationAuthKeyring,
  EnvironmentApplicationAuthRootKeyProvider,
} from "../../services/ApplicationAuthKeyring.js";
import { ApplicationAuthSecretService } from "../../services/ApplicationAuthSecretService.js";
import { PlatformEmailVerification } from "../../services/PlatformEmailVerification.js";

export function testKeyring() {
  return new ApplicationAuthKeyring(
    new EnvironmentApplicationAuthRootKeyProvider({
      activeVersion: 1,
      keys: new Map([
        [1, randomBytes(32)],
        [2, randomBytes(32)],
      ]),
    }),
  );
}
export function testRealmFactory(db: Database, options: Partial<AuthRealmFactoryOptions> = {}) {
  const keyring = options.keyring ?? testKeyring();
  const liveStateInvalidation =
    options.liveStateInvalidation ?? new ApplicationAuthLiveStateInvalidationBus();
  return new AuthRealmFactory({
    db,
    keyring,
    liveStateInvalidation,
    publicBaseUrl: "https://iam.example.test",
    secrets: new ApplicationAuthSecretService(keyring),
    platformVerification: new PlatformEmailVerification(db, false),
    delivery: {
      available: async () => false,
      enqueue: async () => {
        throw new Error("No test delivery");
      },
    },
    configurations: new ApplicationAuthConfigurationRepository(
      db,
      iamTransactions(db),
      keyring,
      liveStateInvalidation,
    ),
    ...options,
  });
}

/** In-process test transport. No broker or DBOS payload ever captures the message. */
export function testMail(
  send: (address: string, secret: string, change: boolean) => Promise<void>,
): AuthDeliveryPort {
  return {
    available: async () => true,
    enqueue: async (_tx, { recipient, secret, purpose }) =>
      send(recipient, secret, purpose === "change"),
  };
}
