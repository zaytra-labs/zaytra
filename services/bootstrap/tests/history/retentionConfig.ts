import { ConfigSchema, type DbConfig } from "@zaytra/service-config";

export function retentionConfig(db: DbConfig, systemUrl = "postgresql://localhost/system") {
  return ConfigSchema.parse({
    global: {
      runtime: "scheduler",
      environment: "development",
      instance: "test",
      log_level: "warn",
    },
    services: {
      jobs: { db: { ...db, schema: "jobs" } },
      maintenance: { db: { ...db, schema: "maintenance" } },
    },
    runtimes: {
      api: {
        roles: ["api"],
        services: ["jobs", "maintenance"],
        broker: { base_url: "http://localhost:9000" },
      },
      worker: { roles: ["worker"], services: ["jobs"] },
      scheduler: { roles: ["scheduler"], services: ["maintenance"] },
    },
    workflows: {
      dbos_database_url: systemUrl,
      instance_id: "test",
      app_name: "test",
      admission_secret: "test".repeat(8),
      execution_version: "v1",
    },
  });
}
