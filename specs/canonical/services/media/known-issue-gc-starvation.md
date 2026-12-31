---
id: ki01
type: rule
title: Repeated publication failures can starve Media garbage collection
service: media
owners:
  - media
parent: "[[specs/canonical/known-issues/index]]"
related:
  - "[[specs/canonical/services/media/workflow-file-garbage-collector]]"
  - "[[specs/canonical/services/media/workflow-file-delete-cleanup]]"
tags:
  - known-issue
  - p1
  - media
---

## Requirements

### BR-ki01 — Persistent publication failures must allow other collection work to progress

Across scheduled runs, the collector must reach eligible trash and expired files even when the
same pending receipts could consume the entire batch limit under BR-gc5t on every run. Failed
publications must remain eligible for retry with their original identity under BR-de47.

#### SC-ki01 — Five thousand pending receipts fail on every run

There are 5,000 pending receipts, one file past trash retention and one expired private file.
Both files are unreferenced and eligible for deletion. No new work arrives. Every publication
for the original receipts fails while storage and publication for the two files succeed.
Over successive scheduled runs the collector deletes both files without exceeding 50 non-empty
candidate batches in any run. The original receipts remain pending.
