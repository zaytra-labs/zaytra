CREATE VIEW "audit"."audit_entry_target_list_view" AS
SELECT
  entries."event_id",
  entries."organization_id",
  entries."project_id",
  entries."aggregate_type",
  entries."aggregate_id",
  entries."actor_type",
  entries."actor_id",
  entries."action",
  entries."command",
  entries."source_service",
  entries."event_type",
  entries."correlation_id",
  entries."history_at",
  entries."occurred_at",
  targets."target_type",
  targets."target_id"
FROM "audit"."audit_entries" entries
INNER JOIN "audit"."audit_targets" targets
  ON targets."event_id" = entries."event_id"
 AND targets."organization_id" = entries."organization_id";
