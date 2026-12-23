---
"zaytra": minor
---

### Breaking changes

- **Storage.** This beta requires fresh PostgreSQL 18 business and DBOS storage. There is no
  in-place conversion of identities, audit history, workflow checkpoints or command receipts.
- **Projects and billing.** IAM owns projects. Remove the standalone `project` service, its routes
  and runtime assignments. The platform reserves `billing`. Remove or rename any project service
  and Admin module with that name. Create projects with `organizationId`, `name` and `displayName`.
  Send both names in `operations.identity` on update. Select notification languages explicitly
  now that project locales are gone.
- **Admin GraphQL.** Call fields directly on `Query` and `Mutation`. Use `organization(by: ...)`,
  read applications on `Organization` and pass exactly one positive page size, `first` or `last`.
  Use `fileCreate` for uploads and external files. Subscriptions are removed. Poll
  `fileUploadFromUrlJob(id: $id)` for URL imports. See the
  [operation changes](https://github.com/zaytra-labs/zaytra/blob/main/specs/docs/adrs/admin-graphql.md).
- **Membership and ownership.** Use `organizationUpdate.operations.members` for membership and
  access changes and `operations.roles` for role definitions. Invitations and removals return
  membership IDs. Role changes return assignment IDs. To transfer ownership, call
  `proposeOwnership` and have the recipient sign in again and accept with `proposalId` and
  `commandKey`.
- **Deletion.** Reuse the same `commandKey` when retrying `organizationDelete` or `projectDelete`.
  Organization deletion also requires the exact `handle`. Read `organizationId` or `projectId`
  and the recovery deadline from the response. Access stops at `PENDING_DELETION`. The
  `projectDeleted` event follows purge.
- **Admin extensions.** Rebuild against SDK 4. Use `useProjectContext()` for project pages or
  check `useAdminContext().scope` first. Replace shared Ant Design imports with components from
  `zaytra/admin`. The shell no longer supplies Ant Design or its style packages.
- **Workflows.** Replace `execution.service` and `WorkflowAdminAuthorizationContext` with
  `execution.scope` and `WorkflowAuthorizationContext`. Pass `adminContext` to root calls and
  `workflowContext` to child calls. Declare `serviceAccess` for service callers. The Workflow
  Control page, GraphQL operations and operator REST API are removed.
- **Audit.** Register `contributions.auditContracts` and send `audit` alongside the event payload.
  Read `AuditEntry.applications` and `operations` in place of `payload`. Reuse a
  `clientMutationId` for retries of the same audit comment. IAM requires writable Audit at startup.

### Upgrade notes

- Finish pending workflows on the old workers and keep the old storage separate. Assign
  `operations` and `billing` to API, worker and scheduler runtimes. Set a stable
  `workflows.instance_id` for the new installation and a new `workflows.execution_version`.
  Keep `global.instance` unique per replica.
- Set `admin.public_base_url` and `admin.auth`. Register the exact Admin origin plus
  `/api/auth/callback` in `ADMIN_AUTH_CALLBACK_URLS`. Share `ADMIN_AUTH_CLIENT_SECRET` between IAM
  and Admin. Give only Admin the cookie keys and active key ID. Configure platform SMTP before
  requiring email verification. Users must sign in again.
- Run `zaytra db migrate` against the new storage. Regenerate service declarations, GraphQL
  schemas and clients, discard cached documents and cursors, and rebuild Admin modules. Deploy
  the gateway, services, Apps, workers, schedulers and Admin together with the same RBAC catalog.
- Configure separate public and private media storage. Run the Media maintenance worker and
  the Audit scheduler. Follow the
  [security history runbook](https://github.com/zaytra-labs/zaytra/blob/main/deploy/security-history/README.md)
  to archive records and authorize retirement. Expired records no longer disappear automatically.

### Added

- Admin and the optional Ops console share a redesigned shell. Enable `admin.ops` on a separate
  hostname with independent credentials and cookie keys. Operators can manage maintenance,
  inspect workflow runs and set usage limits, feature gates and temporary overrides.
- Built-in Billing supports subscriptions and credit packs through Stripe or Paddle. Payments
  start disabled. Configure a merchant and test checkout and webhooks in a sandbox before launch.
- Organizations and projects have a 30-day recovery window. Operator and billing holds are
  independent. Handle `TENANT_SUSPENDED` without ending the user's platform session.

### Security

- Assign tenant roles and operator access explicitly. Email domains no longer confer administrator
  access. Operator invitations require a purpose and, except for Owners, an expiry. Instance
  settings require `requireMfa`. Enforcing it requires password sign-in and ends sessions without
  a verified second factor.
- Grant `project.notifications:read` for settings and previews and `project.notifications:write`
  for changes and test messages. Use `org.audit:read` for organization history.
- Updated the HTML parser used by rich text and notifications and the CSV parser used by Admin.

### Fixed

- Time-based pagination preserves microseconds. Interrupted commands resume event publication
  after restart. Media retries preserve uploads and deletion reports files still in use.
- Failed transactions retain the error code without storing SQL or parameters in workflow history.
