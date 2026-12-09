---
id: "376z"
type: feature
title: "Admin API query `Query.organizationQuery`"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - Query.organizationQuery
implementation:
  - services/iam/src/api/graphql-admin/schema/base.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-0wvp — The organization namespace is available with safe anonymous semantics

`Query.organizationQuery` must return a non-null `OrganizationQuery` namespace both for a platform
user and in the absence of authentication. Availability of the namespace must not imply access to an
organization: each nested field must apply its own nullable or empty-connection semantics and must
not disclose data to an anonymous subject.

#### SC-pm3n — Authenticated opening of the organization namespace

A user with a live platform session requests `organizationQuery`. The field returns a non-null
namespace with the same subject and request context; nested queries can build only the set of
organizations accessible to this subject.

#### SC-fq2w — Anonymous opening of the organization namespace

A client without a platform session requests `organizationQuery` together with `organization` and
`organizations`. The namespace stays non-null, the single field returns `null`, and the list returns
an empty connection without reading organization profiles and without any sign that they exist.

### BR-o28g — Only a platform identity can determine access to organizations

The subject of `OrganizationQuery` must be determined only by the live platform session of the
current request. An application realm user token or cookie passed to the Admin API must be treated
as missing platform authentication and must not grant membership, the owner role, site-admin access
or the right to select an organization. The namespace itself must not read storage, change state,
start a workflow or produce an external side effect.

#### SC-37uh — An application credential does not open an organization

A user of a separate application realm passes their valid credential and requests an organization by
a known global ID. `organizationQuery` does not associate them with a platform user, returns `null`
for the organization and does not read its profile or membership.

#### SC-4qpn — The namespace performs no domain operation

A GraphQL request creates `organizationQuery`, but the nested field is skipped by a directive. The
namespace performs no organization lookup, membership check, SQL or write; the context is not kept
between GraphQL requests.
