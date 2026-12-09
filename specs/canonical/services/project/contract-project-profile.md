---
id: "pp4f"
type: contract
title: Project profile for consumers outside the project service
status: draft
service: project
owners:
  - project
parent: "[[specs/canonical/services/project/index]]"
implementation:
  - services/project/src/scripts/project/GetProjectProfileScript.ts
  - services/project/src/actions/index.ts
  - packages/broker-contracts/src/actions/project.ts
tags:
  - project
  - broker
---

## Requirements

### BR-pp4a — The profile returns the contacts, address and brand of an active project

The `project.getProjectProfile` action must return, for an active project, its identifier,
organization, display name, time zone, default locale, active locales, contact email, E.164 phone
numbers in their stored order, company address and brand: primary and secondary colors, tagline,
short description and social profiles in their stored order. For a deleted, inactive or nonexistent
project the action must return an empty profile. A project without a stored brand must receive the
default brand colors, and a project without an address must receive an empty address.

#### SC-pp4b — Notifications receives the project's brand and phone number

A project has two stored phone numbers, an address in Kyiv and a brand with one Instagram link.
Calling `project.getProjectProfile` returns both phone numbers in their stored order, the address
with country code `UA`, the brand colors and the Instagram link.

#### SC-pp4c — An inactive project has no profile

The project has been moved to status `inactive`. Calling `project.getProjectProfile` for it returns
an empty profile.
