-- Up Migration

DROP TABLE "iam"."casbin_rule";
DROP TABLE "iam"."role_hierarchy";
DROP TABLE "iam"."registered_resource";

ALTER TABLE "iam"."role"
	ADD CONSTRAINT "role_organization_id_domain_id_unique" UNIQUE ("organization_id", "domain", "id");

CREATE TABLE "iam"."role_permission" (
	"organization_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"resource" varchar(128) NOT NULL,
	"action" varchar(16) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "role_permission_pkey" PRIMARY KEY ("role_id", "resource", "action"),
	CONSTRAINT "role_permission_action_check" CHECK ("action" IN ('read', 'write', 'admin')),
	CONSTRAINT "role_permission_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "iam"."organization"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "role_permission_organization_role_fk" FOREIGN KEY ("organization_id", "role_id") REFERENCES "iam"."role"("organization_id", "id") ON DELETE cascade ON UPDATE no action
);

CREATE INDEX "idx_role_permission_org" ON "iam"."role_permission" USING btree ("organization_id");

ALTER TABLE "iam"."user_role"
	DROP CONSTRAINT "user_role_organization_role_fk",
	ADD CONSTRAINT "user_role_organization_domain_role_fk" FOREIGN KEY ("organization_id", "domain", "role_id") REFERENCES "iam"."role"("organization_id", "domain", "id") ON DELETE cascade ON UPDATE no action,
	ADD CONSTRAINT "user_role_organization_member_fk" FOREIGN KEY ("organization_id", "user_id") REFERENCES "iam"."organization_member"("organization_id", "user_id") ON DELETE cascade ON UPDATE no action;

CREATE INDEX "idx_user_role_org_role" ON "iam"."user_role" USING btree ("organization_id", "role_id");
