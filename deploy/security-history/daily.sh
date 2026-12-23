#!/usr/bin/env bash
# Managed one-shot job. Never supply the retention administrator's connection.
set -euo pipefail
umask 077
unset HISTORY_RETENTION_URL
metrics_dir="${HISTORY_METRICS_DIR:-/var/lib/node_exporter/textfile_collector}"
output=$(mktemp)
metrics=$(mktemp "$metrics_dir/.history.XXXXXXXX")
trap 'rm -f -- "$output" "$metrics"' EXIT
end=$(date -u +%FT00:00:00.000Z)
start=$(date -u --date="$end -1 day" +%FT00:00:00.000Z)
failed=0
yarn workspace @zaytra/audit-service history export "$start" "$end" | tee "$output" || failed=1
# Do not convert an empty or truncated command result into a success heartbeat.
if ! jq -e -s '[.[] | select(has("accepted"))] | length >= 24' "$output" >/dev/null ; then
  failed=1
fi
{
  echo "zaytra_history_last_run_seconds $(date -u +%s)"
  echo "zaytra_history_failed $failed"
  jq -r -s '
    "zaytra_history_late \([.[] | (.counts["source.late"] // 0) + (.counts["audit.late"] // 0)] | add // 0)",
    "zaytra_history_oldest_missing_seconds \([.[].oldestMissingSeconds // 0] | max // 0)",
    ([.[].retentionHeadroomSeconds | numbers] | min | select(. != null) | "zaytra_history_headroom_seconds \(.)")
  ' "$output" || echo 'zaytra_history_metrics_error 1'
} > "$metrics"
# The file contains only counts and timestamps.
chmod 0644 "$metrics"
mv -f -- "$metrics" "$metrics_dir/zaytra_history.prom"
exit "$failed"
