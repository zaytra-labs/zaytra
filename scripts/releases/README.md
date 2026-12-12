# Product releases

Write changesets as described in [CONTRIBUTING.md](../../CONTRIBUTING.md). Changesets owns the
version calculation, dependency updates and prerelease state. Its built-in Markdown writer is
disabled. Always use `yarn version:packages` on the release branch. The wrapper captures consumed
notes before Changesets deletes them and writes the product manifest and both relevant changelog
sections in the same version PR. The GitHub action reads the package sections directly.

## Reviewing a release

- `yarn changelog:check` checks history, generated output and changeset structure offline. Pass the
  base commit to compare manifests to the actual changesets consumed by the PR.
- `yarn changelog:test` runs offline tests. `yarn workspace zaytra test` covers the publisher.
- The manifest ID is the platform version. The platform pins the CLI exactly, so every CLI bump also
  bumps the platform. Only changed packages appear in the manifest. Each entry carries a source ID,
  package list and ordered Markdown sections. The shared entry appears once in the product history
  and in each applicable package release.
- The first release is archived verbatim. Beta.2 through beta.5 use the original public changesets.
  The importer handles one intervening beta version PR from retained IDs. A larger gap requires
  reviewing and importing the missing public history first. Keep the public branch's own package
  versions, lockfile version entries and prerelease state when mirroring this tooling. Apply the
  reviewed diff as a fresh commit with a GitHub noreply identity to keep private commit metadata out
  of the public history.
- A prerelease exit links to the existing beta history. Only newly consumed notes are repeated in
  the stable version PR. Published manifests are append-only.

## Publication and recovery

Only the public `zaytra-labs/zaytra` release workflow on main may publish. Local copies and other
repositories can validate and render previews. They must never copy release credentials. The publish
command checks the workflow context before accessing npm. On retry it skips published tarballs,
rechecks npm tags and finishes missing Git tags and releases. Re-run the workflow on the same main
commit after a transient failure. Registry visibility checks retry reads for up to five delays. A
missing version or stale release channel blocks delivery. During beta, a stale additional `latest`
alias generates a warning when no stable version exists. Repair it with an authorized npm account.
Never move a tag backwards.

## Website contract

`yarn changelog:site` reads public npm metadata and GitHub releases using Node and authenticated
`gh`. It writes a local preview under `.zaytra/releases/`. Production adds `--production` to require
matching package versions and npm tags. The timestamp is the last package's GitHub publication time
in UTC, using npm publication times for beta.1. Draft or partial releases fail the build. Markdown
is rendered with raw HTML and images disabled.

The public workflow uploads a `release-feeds` artifact only after a publication or an explicit
manual workflow dispatch without pending changesets. Use manual dispatch to recover a missed
notification. To opt in to notifications, configure `NOTIFY_WEBSITE=true` and a narrowly scoped
`WEBSITE_DISPATCH_TOKEN` on the public repository only after the website has a `repository_dispatch`
receiver for `zaytra-release`. Without these settings the artifact is available for pull-based
synchronization. The website should also check for the newest successful production artifact on a
schedule to recover missed notifications.

The receiver must verify the run ID and SHA against the public main release workflow, reject stale
deliveries, and download the artifact as data. Apply it in the website build workspace with the
adapter from a trusted checkout.

```bash
node scripts/releases/apply-website.mjs "$SITE_BUILD_DIR" "$ARTIFACT_DIR"
```

The adapter handles the first two steps before the website build.

1. Copy `changelog/` and `changelog.json` into `public/` for the index, release permalinks, RSS feed
   and machine-readable history. The JSON envelope has `schemaVersion: 1` and `releases` in
   descending order, each extended with `publishedAt`, `url` and `markdown`.
2. Read `docs.json`. Replace the release list before the policy section in
   `src/content/docs/project--changelog.html` with `html`. Replace the release headings in
   `src/content/docs-pages.json` with `toc`, retaining the policy anchor and navigation.
3. Run the normal website build including the Markdown export, Next.js and Pagefind. Keep the last
   successful deployment if verification or generation fails.
