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
  - .github/workflows/release.yml
  - .github/workflows/security.yml
  - .github/CODEOWNERS
  - packages/zaytra/scripts/release.ts
  - scripts/releases/pr-runs.mjs
  - scripts/releases/evidence.mjs
  - scripts/releases/sbom.mjs
  - scripts/security/audit.mjs
  - scripts/security/exceptions.json
---

## Requirements

### BR-rl01 — Only checked source is published

CI, Smoke and Specs must run on public pull requests. The public repository must require them before
merge into main. A qualifying push to public main must start the release job without starting or
waiting for another round of checks. Only this job may publish, including on manual runs. The
registry must accept it through trusted publishing, and no long-lived registry token may exist.
Actions must be pinned to a commit.

#### SC-rl01 — Publish a reviewed version

The version pull request passes the required checks and merges. Release starts on public main
without waiting for checks on the merge commit. The evidence links the checks of the merged pull
request when the tested and published trees match.

#### SC-rl05 — A required check is unavailable

The public release job finds a skipped coverage job, a failed package smoke test, a missing
specification check or a different tested tree. It must stop before publishing any new version. The
job can still complete missing evidence for versions already on the registry.

### BR-rl02 — A published package leads back to its source and review

Every published version must have evidence with the source commit, the previous release, the
internal reviews named in the commits, the results of the checks, the package integrity and its
provenance. It must have a bill of materials of the packages that npm installs for this version.
Both must be attached to the release of the package. A gap in the evidence must be reported and must
not undo or repeat the publication. The evidence must not name the private repository.

#### SC-rl02 — Trace a deployed package

A reviewer takes the version and integrity of `zaytra` from the lockfile of an image. The evidence
of that release has the same integrity, and names the commit, its successful checks and the internal
review. A mirrored commit without a review trailer gives a warning in the release run.

### BR-rl06 — Validate every candidate before publication

Before publishing the first new package, the publisher must verify each archive's name, version,
executables and exported files. The platform must contain the service manifest and Admin server. The
publisher must install each candidate archive with strict engine checks and produce a CycloneDX bill
of materials from the installed dependency tree. The candidate must only declare Node.js versions
supported by all required dependencies. An invalid optional peer in the installed tree must block
publication even when the lockfile resolves. When the CLI is part of the same publication, the
platform check must install that exact CLI archive. Otherwise it must use the published dependency.
The evidence for a published version must still use its registry package.

#### SC-rl06 — The last archive has an invalid dependency tree

The CLI and authentication archives pass but a conflicting peer dependency prevents a bill of
materials for the platform. All three versions stay unpublished. A subsequent run with a valid
dependency tree can publish the checked archives. A dependency that excludes a Node.js major version
the platform claims to support also blocks publication, even on a compatible build host.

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
