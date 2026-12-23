---
id: "sr16"
type: shared
title: S16 - Personnel and access reviews
owners:
  - people-operations
  - security
tags:
  - soc2-ready
  - governance
  - p1
  - cc1
  - cc2
  - cc6
includes:
  - spec: "op6x"
    ref: "[[specs/canonical/services/iam/contract-operator-access]]"
  - spec: "omem"
    ref: "[[specs/canonical/services/iam/contract-organization-members]]"
  - spec: "ownx"
    ref: "[[specs/canonical/services/iam/contract-ownership]]"
  - spec: "mag1"
    ref: "[[specs/canonical/services/iam/workflow-member-access-grant]]"
  - spec: "3mt8"
    ref: "[[specs/canonical/services/iam/workflow-member-role-change]]"
  - spec: "566r"
    ref: "[[specs/canonical/services/iam/workflow-member-access-remove]]"
  - spec: "vf14"
    ref: "[[specs/canonical/services/iam/workflow-member-remove]]"
  - spec: "2bqh"
    ref: "[[specs/canonical/services/iam/workflow-assign-role]]"
  - spec: "ipok"
    ref: "[[specs/canonical/services/iam/query-authorization-check]]"
---

## Requirements

### BR-rc16 — Account for human and technical access

Hiring, transfers and termination must trigger approved grants or removal across identity,
source, release, support, infrastructure and evidence systems. Periodic reviews must start from
a complete inventory of people, memberships, project roles, privileged accounts and service
identities. Every service identity must have an owner, purpose and next review. The reviewer
must record each decision and verify removals.

#### SC-s216 — Sample a transferred employee

An independent reviewer reconstructs the employee's access before and after transfer. A stale
role is withdrawn and effective revocation is observed. A service identity lacking an owner is
escalated and resolved. The original population and decision dates remain available.
