---
id: "sr05"
type: shared
title: S05 - Authentication and factor assurance
owners:
  - iam
  - admin
  - operations
tags:
  - soc2-ready
  - product
  - p0
  - cc6-1
  - cc6-2
  - cc6-3
includes:
  - spec: "ea7k"
    ref: "[[specs/canonical/shared/embedded-authentication]]"
  - spec: "a5rx"
    ref: "[[specs/canonical/services/iam/contract-admin-oauth]]"
  - spec: "k4hd"
    ref: "[[specs/canonical/services/iam/contract-application-headless-auth]]"
  - spec: "71zr"
    ref: "[[specs/canonical/services/iam/contract-auth-realms]]"
  - spec: "c9rd"
    ref: "[[specs/canonical/services/iam/contract-platform-credentials]]"
  - spec: "8q3s"
    ref: "[[specs/canonical/services/iam/contract-realm-account]]"
  - spec: "o9cn"
    ref: "[[specs/canonical/services/iam/contract-ops-console]]"
  - spec: "iscx"
    ref: "[[specs/canonical/services/operations/contract-instance-settings]]"
---

## Requirements

### BR-s205 — Use trusted evidence of the current sign-in

A fresh installation must make MFA optional. The protected deployment must record its approved
enforcement policy. An instance Owner must be able to require MFA across Admin and Ops. Better
Auth and its supported plugins must own enrollment, verification, recovery and sessions. IAM
must distinguish enrollment, verification of this session and its freshness. An unsupported
method must never satisfy a required factor. Application identities must retain their own realm
policies.

#### SC-rc05 — Revoke the old login path

An Owner enables the requirement. Existing sessions without factor proof lose access. A user
without a factor can enroll and save recovery codes without receiving access. A verified login
succeeds. Removing the instance requirement leaves enrolled accounts protected. A privileged
operation requiring fresh proof stays unavailable when the supported channel provides no such
evidence.
