# Workflow inspection

This service exposes authorized broker reads for topology, executor observations, dependency health
and retained runs. Payload disclosure requires an audit entry. The service has no worker command
channel. DBOS recovers pending workflows when their executor restarts with the same identity and
application version. Observation timestamps are informational only.
