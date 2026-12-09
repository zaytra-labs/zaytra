---
id: "m8kp"
type: feature
title: "`Project` read model contract in the Admin API"
status: draft
service: project
owners:
  - project
parent: "[[specs/canonical/services/project/index]]"
api:
  - Project
tags:
  - admin
  - graphql
  - query
  - project
  - read-model
---

## Requirements

### BR-a9g4 — The Project profile returns all canonical fields

An accessible `Project` must return a global ID of type `Project`, the stored `name`, `displayName`,
`status`, `timezone`, the nullable `email`, `createdAt` and `updatedAt`. The status must use the
public values `ACTIVE` and `INACTIVE`, and the dates must use the `DateTime` contract. No field must
be built from unverified client values or a stale profile snapshot.

#### SC-y6b3 — Full profile of an existing project

An administrator reads an accessible project with a filled-in email. The response contains a global
ID of type `Project`, the stored profile, the public status and both timestamps.

#### SC-u2j8 — Missing email

An accessible project has no email set. `Project` returns `email: null`, does not substitute an
empty string and does not violate the non-null contracts of the other profile fields.

### BR-d6s2 — Project returns canonical Federation references

`organization` for an accessible project must be a non-null Federation reference of type
`Organization` with the global ID of the owning organization. `membership` must be a non-null
reference of type `Membership` with the domain `project:<projectId>` and the canonical identity of
the same organization. The domain must use the internal ID of exactly the returned project; the
project service must not copy the `Organization` or `Membership` profile.

#### SC-r5c1 — Organization and membership references

`organization` and `membership` are available as non-null references. `organization.id` decodes as
type `Organization`, and `membership` contains the domain of this project and the identity of the
same organization, suitable for resolving the Federation entity.

### BR-f8k3 — Locale projections are complete, consistent and deterministic

`locales` must contain only active configured codes, and `languageSettings` must contain all
configured locales, including inactive ones, exactly once each, with `code`, a non-empty display
`name` and `isActive`. `defaultLocale` must be configured, active and present in `locales`. Both
lists must have a stable order by locale code that does not depend on the order of storage rows.

#### SC-h7w2 — Active, inactive and ordered locales

The project has active `de` and `en`, inactive `fr` and default locale `en`. `locales` contains `de`
and `en` in code order, and `languageSettings` contains all three codes in the same deterministic
order with the correct flags and display names.

#### SC-z3d9 — A fresh request reflects a locale change

After a successful creation, deletion, activation or choice of the default locale, a new GraphQL
request returns the current `locales`, `languageSettings` and `defaultLocale` without a stale
cross-request snapshot.

### BR-p2r7 — Contact details and address reflect the stored state

`contactDetails` must be non-null and return `name` equal to `displayName`, `slug` equal to `name`,
the same nullable `email`, and `phoneNumbers` with all phone numbers in their stored order. Without
phone numbers, `phoneNumbers` must be an empty list. `address` must be `null` if no address is
configured; otherwise it must return a non-null `countryCode` and the stored nullable `companyName`,
`addressLine1`, `addressLine2`, `city`, `administrativeArea` and `postalCode` without substituting
empty strings or default values.

#### SC-b6v5 — Ordered and missing phone numbers

A project with two phone numbers returns them in `phoneNumbers` in their stored order. A project
without phone numbers returns `phoneNumbers: []`, does not substitute `null` and keeps consistent
`name`, `slug` and `email`.

#### SC-n4q8 — Missing and configured address

Before configuration, `address` is `null`. After a full replacement of the address, a fresh request
returns a non-null `countryCode` and each nullable field `companyName`, `addressLine1`,
`addressLine2`, `city`, `administrativeArea` and `postalCode`, including explicit `null` values, and
does not change the other sections of the project.

### BR-w4m6 — Brand is complete and uses typed Media references

`brand` must be non-null. Without configuration it must return `defaultLogo`, `squareLogo` and
`coverImage` equal to `null`, `primaryColor: #1677FF`, `secondaryColor: #101112`, the nullable
`slogan` and `shortDescription` equal to `null`, and `socialLinks: []`. A stored brand must be
returned in full, social links in their stored order with non-null `platform` and `url`, and each
image as a `File` reference with a global ID of type `File`.

#### SC-x2f7 — Default brand values

The project has no brand record. `Project` returns a non-null object with the documented colors,
nullable fields, Media references and an empty list of social links.

#### SC-g8k4 — Brand with files and social links

The brand contains Media IDs and ordered social links. The response returns each image as a `File`
reference of the correct type and preserves the order and the `platform` and `url` values of the
social links.

### BR-t3v8 — Regional settings have a complete contract

`defaults` must be non-null and reflect the stored `timezone`, matching the field of the same name
on the same `Project`. The initial value of `timezone` must be `UTC` if no time zone was set when
the project was created.

#### SC-c2m6 — Initial settings

A new project created without an explicit time zone returns `UTC` in `defaults`, equal to
`Project.timezone`.

#### SC-p9h4 — Stored settings

The project has a changed time zone. A fresh request returns it in `defaults.timezone`, and this
value matches `Project.timezone`.

### BR-k7n4 — The project model is consistent across all read paths

The same accessible project in the same canonical state must return the same global ID, profile,
locales, nested settings and Federation references regardless of whether it is read as the current
project or appears in the project list. No path must return a truncated or separate version of the
`Project` model.

#### SC-w3e8 — A project on different read paths

One accessible project is read through `ProjectQuery.currentProject` and as an edge node of
`ProjectQuery.projects`. Both paths return the same global ID, profile, locales, nested settings and
Federation references.

### BR-t9b3 — Models of multiple projects are isolated by identity

When several `Project` objects are read, the profile, locales, phone numbers, `address`, `brand`,
social links and `defaults` of each object must relate only to its internal ID. The list path must
not mix or reuse the settings of a neighboring project. An unexpected read error must not be masked
by an object of another project, a stale cross-request cache or a successful default value.

#### SC-k4y7 — Different settings in a list read

Two projects of the same organization have different `contactDetails`, addresses and `brand`. A
single `projects` page returns both projects, and each nested section contains only the values of
its own project.

#### SC-f6t2 — Read error in a nested section

Storage fails while reading the profile or a configured section of one of several projects. GraphQL
preserves the original error code if one is defined, reports in `errors[].path` the actual response
path with aliases, the edge index and the nested field name, and applies standard `null` propagation
according to the schema nullability. The response does not substitute data of a neighboring project,
a stale cross-request cache or an arbitrary successful default value.

### BR-v6s4 — Project sections form a consistent request snapshot

All fields of one `Project` object, including the profile, locales and settings sections, must
correspond to one committed canonical state. With a concurrent `projectUpdate`, a request may see
either the complete state before the change or the complete state after it is committed, but must
not mix section versions. A repeated appearance of the same Project in one GraphQL request must use
the same snapshot of the current request; the snapshot must not carry over to the next request.

#### SC-v6s4 — Concurrent update of several sections

While a GraphQL request reads the profile, locales and settings of a project, a concurrent
`projectUpdate` atomically changes several sections. All returned fields correspond either to the
state before the update or to the state after it; there is no combination of old and new sections,
and the next request sees the last committed state.
