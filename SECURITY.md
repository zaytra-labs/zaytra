# Security policy

Zaytra handles identity, access control, secrets of Apps and durable workflows, so we take reports
of security issues seriously and thank everyone who reports them responsibly.

## Supported versions

Zaytra is in early development and has not reached `1.0`. Security fixes are made on `main` and
released in the next version of the `zaytra` and `@zaytra/cli` packages. Earlier releases do not
receive backports; upgrade to the latest release to get a fix.

| Version        | Supported |
| -------------- | --------- |
| Latest release | Yes       |
| Older releases | No        |

## Reporting a vulnerability

**Do not open a public issue, pull request or discussion for a security problem.**

Report it privately through GitHub: open the **Security** tab of this repository and choose **Report
a vulnerability**. The report is visible only to the maintainers.

Please include:

- the affected package and version, or the commit;
- the component (for example IAM, RBAC, the Admin gateway, Apps ingress, Workflow Control or the
  CLI) and the configuration needed to reproduce the issue;
- the steps to reproduce, a proof of concept if you have one, and the impact you expect;
- whether the issue is already known publicly.

## What to expect

- We confirm that we received the report within five business days.
- We investigate, keep you informed about progress and may ask for more details.
- When a fix is ready, we release it, publish a GitHub security advisory and request a CVE where
  appropriate. We credit you in the advisory unless you ask us not to.

Please give us reasonable time to release a fix before you disclose the issue publicly, and do not
access, modify or delete data that does not belong to you while you investigate.

## Fix deadlines

The deadline starts when the issue is confirmed: when we reproduce a report, or when a scan finds an
advisory for a production dependency or for the runtime image that has a fix.

| Severity | Deadline   | Longest exception |
| -------- | ---------- | ----------------- |
| Critical | 7 days     | 14 days           |
| High     | 30 days    | 30 days           |
| Medium   | 90 days    | Not needed        |
| Low      | Next minor | Not needed        |

The `Security` workflow scans both lockfiles and the runtime image every day and on every change to
them. A high or critical finding fails it.

An exception is an entry in `scripts/security/exceptions.json` that is approved in a pull request by
a code owner who did not write it. It has these fields.

| Field        | Meaning                                                      |
| ------------ | ------------------------------------------------------------ |
| `id`         | GitHub advisory ID, or the ID from the report without one    |
| `package`    | Affected package                                             |
| `severity`   | `high` or `critical`                                         |
| `owner`      | Team that fixes the issue                                    |
| `reason`     | Why the issue cannot be used in Zaytra, or what mitigates it |
| `approvedOn` | Approval date, `YYYY-MM-DD`                                  |
| `expiresOn`  | Last valid day, `YYYY-MM-DD`                                 |

An expired exception fails the workflow again. A new exception for the same advisory needs a new
review with the current state of the fix.

## Verifying a release

Packages are published only by the release workflow of `zaytra-labs/zaytra` through npm trusted
publishing. No npm token exists. Check the origin of installed packages with
`npm audit signatures`.

Every GitHub release has two files for its package.

- `*.release-evidence.json` lists the source commit, the previous release, the check results,
  the package integrity and the link to its npm provenance.
- `*.cdx.json` is the CycloneDX SBOM of what npm installs for this version.

## Scope

The policy covers the code in this repository, including the `zaytra` and `@zaytra/cli` packages and
the modified copy of DBOS Transact in `packages/dbos`. A vulnerability in the upstream DBOS Transact
that also affects the upstream project should additionally be reported to DBOS, Inc. Vulnerabilities
in other third-party dependencies should be reported to their maintainers; tell us as well if Zaytra
is affected.
