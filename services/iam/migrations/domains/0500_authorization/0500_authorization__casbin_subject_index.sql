-- Up Migration

CREATE INDEX "idx_casbin_rule_org_ptype_v0"
ON "iam"."casbin_rule" USING btree ("organization_id", "ptype", "v0");
