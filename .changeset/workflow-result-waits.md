---
"zaytra": patch
---

### Improved

Short workflow calls such as organization and project creation return sooner. The client checks for
results more often during the first second of an active wait, then resumes normal polling.
