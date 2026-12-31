import { listenToPostgresChannel } from "@zaytra/service-runtime";
import { Pool } from "pg";
import type {
  ApplicationAuthLiveStateInvalidationEvent,
  ApplicationAuthLiveStateInvalidationHandler,
  ApplicationAuthLiveStateInvalidationPort,
} from "../../events/application-auth/ApplicationAuthLiveStateInvalidation.js";

const CHANNEL = "iam_application_auth_live_state_invalidation";

/** Fan out auth state changes between API and worker runtimes sharing the IAM database. */
export class PostgresApplicationAuthLiveStateInvalidation implements ApplicationAuthLiveStateInvalidationPort {
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    const url = new URL(databaseUrl);
    url.searchParams.delete("schema");
    // One connection for the LISTEN session and one for publishing.
    this.pool = new Pool({ connectionString: url.toString(), max: 2 });
    this.pool.on("error", () => undefined);
  }

  async publish(event: ApplicationAuthLiveStateInvalidationEvent): Promise<void> {
    await this.pool.query("select pg_notify($1, $2)", [CHANNEL, JSON.stringify(event)]);
  }

  async subscribe(
    handler: ApplicationAuthLiveStateInvalidationHandler,
  ): Promise<() => Promise<void>> {
    const listener = await listenToPostgresChannel(this.pool, CHANNEL, (payload) => {
      try {
        const event = JSON.parse(payload) as ApplicationAuthLiveStateInvalidationEvent;
        void Promise.resolve(handler(event)).catch(() => undefined);
      } catch {
        // A malformed notification cannot invalidate a cached token.
      }
    });
    return async () => {
      await listener.unlisten();
      await this.pool.end();
    };
  }
}
