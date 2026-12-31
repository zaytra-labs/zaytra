# IAM authorization comparison

Run from the root of a built checkout on Node 24 with an empty, isolated PostgreSQL 18 database
named `zaytra_iam_rbac_bench`. Supply its connection string in `IAM_RBAC_BENCH_DATABASE_URL`. The
fixture step checks the name and version and only inserts new data. Use a fresh database for another
seed. No production service imports the archived code or benchmark.

Set `IAM_RBAC_BASELINE_REF` to a compatible Git revision that contains the previous
`CasbinService` implementation and its single and batch authorization scripts.

```sh
set -e
root=$(pwd)
base=$(git rev-parse --verify "${IAM_RBAC_BASELINE_REF:?Set the baseline revision}^{commit}")
export IAM_RBAC_BASELINE_COMMIT="$base"
export IAM_RBAC_BASELINE=$(mktemp -d)
export IAM_RBAC_BENCH_TREE=$(git write-tree)
git archive "$base" services/iam/src services/iam/package.json services/iam/tsconfig.json packages/rbac |
  tar -x -C "$IAM_RBAC_BASELINE"
ln -s "$root/node_modules" "$IAM_RBAC_BASELINE/node_modules"
mkdir -p "$IAM_RBAC_BASELINE/services/iam/node_modules/@zaytra"
ln -s "$IAM_RBAC_BASELINE/packages/rbac" "$IAM_RBAC_BASELINE/services/iam/node_modules/@zaytra/rbac"
node_modules/.bin/tsc -p "$IAM_RBAC_BASELINE/packages/rbac/tsconfig.json"
node_modules/.bin/tsc -p "$IAM_RBAC_BASELINE/services/iam/tsconfig.json"
cd services/iam
node --import tsx benchmarks/authorization.ts --seed
node --import tsx benchmarks/authorization.ts > "$IAM_RBAC_BASELINE/one.jsonl"
node --import tsx benchmarks/authorization.ts --reverse > "$IAM_RBAC_BASELINE/two.jsonl"
node --import tsx benchmarks/authorization.ts > "$IAM_RBAC_BASELINE/three.jsonl"
```

Stage the exact files being compared before recording the Git tree. The baseline uses the archived
IAM scripts, repositories and RBAC package with the same installed runtime dependencies. The cache
is off for both engines. One process issues one operation at a time through the same pool. The
middle process reverses engine order. Each measurement records the first invocation of the point
separately, warms up 20 times and measures 100 invocations. Assertions and fixture setup happen
outside the intervals. `SC-rb16` has different expected decisions, so it has its own row.

Each custom-role shape has one assignment per user. Shared roles use one project. The multi-project
shape distributes users across ten role IDs in five projects. Allowed and denied legal tuples
alternate and the last request duplicates the first. Size one uses a hit. Embedded timings are in
milliseconds. Throughput divides all checks by total measured time. The heap statistic is the median
change in V8 heap bytes during construction, including incidental garbage collection. It measures
allocation pressure. Retained process memory requires a separate measurement.

The phase measurements capture actual Drizzle statements. The SQL interval includes transport and pg
decoding. The response size is the UTF-8 length of the JSON representation of returned rows.
Replaying a captured response without the network measures preparation, decoding, validation and
freezing in the new reader. The baseline combines row handling and model construction, using its
three independent role queries. Both model checks use prebuilt Enforcers. The 1,000-assignment
comparison instruments Casbin only in the benchmark process to count incremental role link updates
with identical rows. Each grid point also includes an `EXPLAIN (ANALYZE, BUFFERS)` plan.
