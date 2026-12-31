---
id: ki02
type: rule
title: A lock wait can exhaust the deletion deadline before storage authorization
service: media
owners:
  - media
parent: "[[specs/canonical/known-issues/index]]"
related:
  - "[[specs/canonical/services/media/workflow-file-hard-delete]]"
  - "[[specs/canonical/services/media/workflow-file-update]]"
  - "[[specs/canonical/services/media/workflow-file-garbage-collector]]"
tags:
  - known-issue
  - p2
  - media
---

## Requirements

### BR-ki02 — Check the remaining request time before authorizing deletion

If the request deadline has already passed when the worker obtains the file lock, it must not
authorize or send a storage request. With no prior authorization and the original claim still
held, the worker must record a retryable failure and return the file to the trash. A timeout
after authorization must retain the protection of BR-hd7p and BR-fug9.

#### SC-ki02 — The first request expires while waiting for the lock

A worker has 60 seconds to issue and complete its first deletion request. It obtains the file
lock after 61 seconds, still owns the claim and has never received storage authorization.
No request reaches storage. The file returns to `SOFT_DELETED` with `RETRYABLE` and a failure
time. The owner can restore it without waiting for stale claim recovery under BR-gc3n.

#### SC-ki03 — An earlier request has an unknown outcome

The first request reached storage but its response was lost. A retry exhausts its deadline
waiting for the lock. The worker sends no further request. The file remains in `DELETING`,
restore stays blocked and the full storage charge remains in effect.
