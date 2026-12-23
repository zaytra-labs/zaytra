---
id: "rel1"
type: shared
title: Publication authority and release evidence
owners:
  - release
tags:
  - release
  - soc2-ready
related:
  - "[[specs/canonical/shared/soc2-ready/s02-release-checks]]"
implementation:
  - .github/workflows/ci.yml
  - .github/workflows/detect-changes.yml
  - .github/workflows/smoke.yml
  - .github/workflows/specs.yml
  - .github/workflows/release.yml
  - .github/workflows/security.yml
  - packages/zaytra/scripts/release.ts
  - scripts/releases/pr-runs.mjs
  - scripts/releases/evidence.mjs
  - scripts/security/audit.mjs
  - scripts/security/exceptions.json
---

## Requirements

### BR-rl01 — Only checked source is published

CI, Smoke and Specs must run on pull requests. The public repository must require them before merge
into main. When only files under `.github/workflows/` change, language, changeset and workflow
validation must still run. Build, tests, coverage, Smoke, Specs and pull request security scans must
be skipped for those changes unless the pull request carries the `full-ci` label. Adding the label
must start the usual checks for the current revision.

A qualifying push to public main, including a change to the release workflow, must start the release
job without starting or waiting for another round of checks. Only this job may publish, including on
manual runs. The registry must accept it through trusted publishing, and no long-lived registry
token may exist. Actions must be pinned to a commit.

#### SC-rl01 — Publish a reviewed version

The version pull request passes the required checks and merges. Release starts on public main
without waiting for checks on the merge commit. The evidence links the checks of the merged pull
request when the tested and published trees match. Missing results produce a warning.

#### SC-rl05 — Review a workflow change

A pull request changes only the release workflow. Workflow validation runs and the build is skipped.
Adding `full-ci` starts the build, E2E, coverage, Smoke and Specs. A pull request that also changes
a source file runs those checks without a label.

### BR-rl02 — A published package leads back to its source and checks

Every published version must have evidence with the source commit, the previous release, the check
results, the package integrity and its provenance. It must have a bill of materials of the packages
that npm installs for this version. Both must be attached to the release of the package. A gap in
the evidence must be reported and must not undo or repeat the publication.

#### SC-rl02 — Trace a deployed package

A reviewer takes the version and integrity of `zaytra` from the lockfile of an image. The evidence
of that release shows the same integrity and identifies the commit and its successful checks.
Missing check results or missing npm provenance trigger a warning in the release run.

### BR-rl04 — Interrupted evidence can be completed

A rerun of the release workflow or a manual start without pending changesets must complete the
current versions whose release lacks the evidence or the bill of materials. It must not publish a
package again or change a complete release. The evidence must describe the tagged commit even when
main has moved on. A version without a Git tag, such as the first manual publication of a package,
must not stop the evidence of the other packages.

#### SC-rl04 — The bill of materials fails after publication

Three packages are on the registry, and one of them was published by hand without a tag. The run
publishes the other two and fails while it writes the second bill of materials. A manual start on a
later commit publishes nothing, skips the untagged package and the complete release, and attaches
both files of the second package with its own commit.

### BR-rl03 — Known vulnerabilities have a deadline

The production dependencies of both lockfiles and the runtime image must be scanned every day and on
each change to them. A high or critical finding must fail the scan. An exception must name the
advisory, the package, an owner, a reason and an expiry date within the limit of its severity. It
must apply only to that advisory and package and must stop working after its expiry. A scan without
findings must pass, and a scan without a readable result must fail.

#### SC-rl03 — An exception expires

A high advisory has no usable fix, and the team approves an exception for 30 days. The scan reports
the finding as accepted. On the day after the expiry the scan fails again. An exception for a longer
time or without an owner is rejected.
