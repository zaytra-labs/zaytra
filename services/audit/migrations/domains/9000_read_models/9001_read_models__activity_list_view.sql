CREATE VIEW "audit"."audit_activity_list_view" AS
SELECT
  'ENTRY:' || entry."event_id" AS "activity_id",
  'ENTRY'::varchar(16) AS "item_type",
  entry."event_id" AS "reference_id",
  entry."organization_id",
  entry."project_id",
  entry."target_type" AS "entity_type",
  entry."target_id" AS "entity_id",
  entry."history_at" AS "occurred_at"
FROM "audit"."audit_entry_target_list_view" entry WHERE entry."project_id" IS NOT NULL
UNION ALL
SELECT
  'COMMENT:' || comment."id"::text AS "activity_id",
  'COMMENT'::varchar(16) AS "item_type",
  comment."id"::text AS "reference_id",
  comment."organization_id",
  comment."project_id",
  comment."entity_type",
  comment."entity_id",
  comment."created_at" AS "occurred_at"
FROM "audit"."audit_comments" comment;
