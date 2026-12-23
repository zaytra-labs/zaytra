# Rotating keys and responding to a leaked key

This guide covers every key family that a Zaytra deployment uses. Assign an owner to each family in
the environment's change record before the first production deploy. The owner approves a rotation,
keeps its record and confirms retirement.

## Rules

1. Generate each value with a cryptographically secure generator, separately for each environment.
2. Never put a value in a command line, a ticket, a log or the repository. Put it in the secret
   store and release a bundle with a new `version` in that secret binding.
3. Record who approved the change, the key version or identifier, the time of each step and the
   check that allowed the old value to be removed. Never record the value.
4. A backup needs the keys that were in use when it was made. Keep a retired IAM or Apps key in the
   secret store, out of the deployment, until the last backup that needs it expires.
5. Run a restore with the retained keys before the first planned rotation in production.

## Key families

| Secret                                                                     | Protects                               | Planned interval | Overlap of old and new                         | Old value may be removed when                                   |
| -------------------------------------------------------------------------- | -------------------------------------- | ---------------- | ---------------------------------------------- | --------------------------------------------------------------- |
| `IAM_APPLICATION_AUTH_ROOT_KEYS`                                           | Realm secrets and encrypted IAM data   | 12 months        | Yes, by version                                | `rotate-keys` no longer lists the version, and no backup needs it |
| `ADMIN_AUTH_COOKIE_KEYS`, `OPS_AUTH_COOKIE_KEYS`                           | Admin and Ops browser sessions         | 6 months         | Yes, by key ID                                 | The longest session issued with the old key has ended           |
| `ADMIN_CONTEXT_PRIVATE_KEY`, `ADMIN_CONTEXT_PUBLIC_KEYS`                   | Signed Admin request context           | 6 months         | Yes, by key ID in the public set               | Every gateway signs with the new key for more than two minutes  |
| `ADMIN_AUTH_CLIENT_SECRET`, `OPS_AUTH_CLIENT_SECRET`                       | OAuth clients of Admin and Ops         | 12 months        | No, IAM and Admin switch together              | Both processes run with the new value                           |
| `ZAYTRA_BROKER_TOKEN`, `ZAYTRA_BROKER_TOKENS`                              | Calls between runtimes                 | 12 months        | No, all runtimes switch together               | Every runtime runs with the new values                          |
| `ZAYTRA_WORKFLOW_ADMISSION_SECRET`                                         | Admission of durable workflows         | 12 months        | No, all runtimes switch together               | Admitted workflows are finished and every runtime is replaced   |
| `ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN`, `OPS_GATEWAY_TOKEN`               | Private IAM endpoints                  | 12 months        | No, both sides switch together                 | Both sides run with the new value                               |
| `APPS_SECRET_MASTER_KEY`                                                   | Stored App secrets                     | On compromise    | No, stored secrets cannot be re-encrypted      | Every App secret is entered again                               |
| `PGPASSWORD`, `DATABASE_URL`, `DBOS_DATABASE_URL`, `S3_*`, `UPSTASH_*`     | Databases, object storage and cache    | 90 days          | Yes, with a second login or access key         | The provider shows no use of the old credential                 |
| `IAM_PLATFORM_SMTP_URL`, `GRAFANA_*`, `SENTRY_DSN`                         | External providers                     | 12 months        | Yes, with a second provider credential         | The provider shows no use of the old credential                 |

The intervals are defaults. An environment may set shorter ones.

## IAM root keys

`IAM_APPLICATION_AUTH_ROOT_KEYS` is a JSON map of version to a base64-encoded 32-byte key.
`IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION` in `env` selects the version for new records.

1. Add the new version to the map and keep the active version. Deploy, and confirm that every
   runtime that hosts IAM is ready.
2. Set the active version to the new one and deploy again. All replicas now write with the new
   version and can still read the old one.
3. Run the rotation in a container of a runtime that hosts IAM. The launcher loads the secrets. Take
   the CLI path from the command of the migration service in `swarm/migration.generated.json`.

   ```bash
   docker exec <iam-container> node /opt/zaytra/launch.cjs node <cli-path> iam rotate-keys --from 1 --to 2
   ```

   The platform realm changes without ending sessions. If application realms still use the old
   version, the command changes nothing and reports their number. Rotating them signs their users
   out: choose a time, then repeat with `--end-application-sessions`.

4. Repeat the command until it reports success. It skips records locked by running requests.
5. Check that the reported versions in use do not contain the old one. Repeat the command after the
   longest running transition, such as a one-time code or a delivery, has expired.
6. Remove the old version from the map and deploy. IAM refuses to start if a record still needs it.

## Cookie keys and context signing keys

1. Add the new key under a new key ID. For the context key, add its public part to
   `ADMIN_CONTEXT_PUBLIC_KEYS`. Deploy.
2. Switch the active ID: `ADMIN_AUTH_ACTIVE_COOKIE_KID`, `OPS_AUTH_ACTIVE_COOKIE_KID` or
   `ADMIN_CONTEXT_ACTIVE_KID` together with `ADMIN_CONTEXT_PRIVATE_KEY`. Deploy.
3. Remove the old key when the condition in the table is met.

## Values without overlap

The deploy order `platform → stop application → migration → application` starts all processes with
one set of values. Change the value in the secret store, release a bundle with the new binding
version and run the normal deploy. For the workflow admission secret, first stop new work and let
admitted workflows finish.

An OAuth client secret also has a digest in the IAM database, and IAM refuses to start when they
differ. Change the digest of `zaytra-admin` or `zaytra-ops` in the same maintenance window, with a
reviewed database change, before the application starts.

## When a key has leaked

1. Open an incident and name its owner. Record the time and the source of the report.
2. Limit the use of the key first: revoke it at its provider, or switch to a new value with a deploy.
   Do not wait for the overlap period. Remove the old value from the deployment as soon as the new
   one works, even if that ends sessions.
3. Apply the extra steps for the family:
   - **IAM root keys**: rotate with `--end-application-sessions`. Assume that data encrypted with the
     leaked version is known to the attacker if they could also read the database or a backup.
     Replace provider credentials, revoke platform sessions and ask users to enrol their
     authenticator again. Token signing keys rotate every 30 days: replace the current ones at once
     with a reviewed change of `iam.auth_jwks`, and restart IAM.
   - **Cookie or context key**: remove the old key at once. Users of that client sign in again.
   - **OAuth client secret, resolver or gateway token**: switch both sides and revoke the active
     sessions of that client.
   - **Broker token or admission secret**: replace the values of all runtimes, and review internal
     calls in the logs for the exposure period.
   - **`APPS_SECRET_MASTER_KEY`**: revoke the App credentials at their providers, set a new master
     key and enter every App secret again.
   - **Database or storage credential**: revoke the login, then review its database activity log.
4. Reconcile the security journal for the exposure period and preserve the result.
5. Close the incident when the old value is refused, the affected data is assessed and a restore
   with the current keys has been tested.
