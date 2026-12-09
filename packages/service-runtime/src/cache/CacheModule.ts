import {
  Inject,
  Injectable,
  Logger,
  Module,
  type DynamicModule,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import {
  closeCache,
  configureCache,
  metric,
  startCache,
  type CacheDatabaseConnection,
} from "@zaytra/cache";
import { buildDbUrl, type CacheConfig, type DbConfig } from "@zaytra/service-config";
import { DATABASE_CLIENT, type DatabaseClient } from "../database/DatabaseModule.js";
const SCHEDULER = Symbol("CACHE_SCHEDULER");
const CONFIG = Symbol("CACHE_CONFIG");
/** Interval of journal cleanup and version table metrics. */
export const CACHE_MAINTENANCE_MS = 60_000;
/** Journal rows per cleanup `DELETE`: a single large `DELETE` would hold back the `xmin` horizon. */
export const CACHE_JOURNAL_DELETE_BATCH = 5000;
/**
 * The process version channel and, in the scheduler role, cleanup of the `cache.tag_changes` journal and
 * version table metrics.
 */
@Injectable()
class CacheVersionsLifecycle implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("CacheVersions");
  private maintenance?: ReturnType<typeof setInterval>;
  constructor(
    @Inject(DATABASE_CLIENT) private readonly client: DatabaseClient,
    @Inject(SCHEDULER) private readonly scheduler: boolean,
    @Inject(CONFIG) private readonly config: CacheConfig | undefined,
  ) {}
  async onModuleInit() {
    await startCache();
    if (!this.scheduler) {
      return;
    }
    this.maintenance = setInterval(() => {
      void this.maintain().catch((error) =>
        this.logger.warn({ error }, "Cache journal maintenance failed"),
      );
    }, CACHE_MAINTENANCE_MS);
    this.maintenance.unref();
  }
  /**
   * Journal cleanup: rows older than `retention_seconds` in batches of `CACHE_JOURNAL_DELETE_BATCH`;
   * each batch is a short separate transaction.
   */
  private async maintain() {
    const retention = this.config?.versions.retention_seconds ?? 900;
    for (;;) {
      const { rowCount } = await this.client.query(
        `DELETE FROM cache.tag_changes
          WHERE id IN (
            SELECT id FROM cache.tag_changes
             WHERE created_at < now() - make_interval(secs => $1)
             ORDER BY created_at
             LIMIT $2)`,
        [retention, CACHE_JOURNAL_DELETE_BATCH],
      );
      if ((rowCount ?? 0) < CACHE_JOURNAL_DELETE_BATCH) {
        break;
      }
    }
    const { rows } = await this.client.query<{
      versions: number;
      changes: number;
      horizon: number;
      queue: number;
    }>(
      `SELECT (SELECT reltuples FROM pg_class WHERE oid = 'cache.tag_versions'::regclass)::float8 AS versions,
              (SELECT reltuples FROM pg_class WHERE oid = 'cache.tag_changes'::regclass)::float8 AS changes,
              COALESCE((SELECT EXTRACT(EPOCH FROM clock_timestamp() - min(xact_start))
                          FROM pg_stat_activity WHERE backend_xid IS NOT NULL), 0)::float8 AS horizon,
              pg_notification_queue_usage()::float8 AS queue`,
    );
    const row = rows[0];
    if (row) {
      metric("cache_tag_versions_rows", Math.max(0, row.versions));
      metric("cache_tag_changes_rows", Math.max(0, row.changes));
      metric("cache_versions_horizon_age_seconds", row.horizon);
      metric("cache_pg_notification_queue_usage", row.queue);
    }
  }
  async onModuleDestroy() {
    clearInterval(this.maintenance);
    await closeCache();
  }
}
/**
 * Process cache: L2 values in Upstash, tag versions and the journal in the business data database of
 * `DatabaseModule` (ADR-022). The version pool and the channel listener are opened from the same connection.
 */
@Module({})
export class CacheModule {
  static forRoot(
    options: CacheConfig | undefined,
    scheduler: boolean,
    database: DbConfig,
  ): DynamicModule {
    configureCache({ ...options, database: cacheDatabaseConnection(database) });
    return {
      module: CacheModule,
      providers: [
        { provide: SCHEDULER, useValue: scheduler },
        { provide: CONFIG, useValue: options },
        CacheVersionsLifecycle,
      ],
    };
  }
}
/** Tag versions connection: the same business data database as the shared `DatabaseModule` pool. */
export function cacheDatabaseConnection(database: DbConfig): CacheDatabaseConnection {
  return { connectionString: buildDbUrl({ ...database, schema: null }) };
}
