---
"zaytra": patch
---

### Fixed

The backend starts and reuses the configured workflow transaction pool when npm installs separate
copies of the PostgreSQL driver for the platform and the DBOS adapter.
