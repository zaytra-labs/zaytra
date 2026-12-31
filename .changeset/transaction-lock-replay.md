---
"zaytra": patch
---

### Fixed

IAM stops retrying a deadlocked write. Replaying a PostgreSQL commit failure preserves the driver
code without storing the failed statement or driver details in workflow history.
