# DBOS worker orchestration

The API owner runs Conductor on the configured conductor port. The WebSocket handshake verifies the
application key and requests executor identity. PostgreSQL records the connection owner,
incarnation, heartbeat and node lease in the workflow_control schema.

An expiry pass marks lost executors as disconnected and then dead. A controller locks each dead
executor, checks for pending workflows with a healthy peer of the same application and version, and
requests recovery if needed. Only a fresh empty check retires the incarnation. PostgreSQL
notifications route requests to the node holding the WebSocket. The transport never replays
requests.

HTTP exposes only /healthz and /readyz. The scheduler owns DBOS history retention. The workflow
runtime owns command admission and scheduled task buckets.
