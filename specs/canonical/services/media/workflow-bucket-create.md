---
id: "urzr"
type: feature
title: "Internal `bucketCreate` workflow"
status: verified
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
implementation:
  - services/media/src/workflows/bucket-create/BucketCreateWorkflow.ts
  - services/media/src/workflows/bucket-create/dto/BucketCreateDto.ts
  - services/media/src/workflows/bucket-create/scripts/BucketCreateScript.ts
  - services/media/src/repositories/BucketRepository.ts
  - services/media/src/infrastructure/media/urlFetchPolicy.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-bk1a — A bucket is created only within an allowed project scope

`bucketCreate` must require the `write` permission on the `project.data` resource in the domain
`project:<projectId>` of the organization from the workflow context. The bucket being created must
belong to exactly this project; the input must not allow substituting `projectId` or
`organizationId`. Missing authentication, missing permission, or a tenant scope mismatch must end
the command before the bucket is created and the event is published.

#### SC-bk1b — An administrator creates a bucket for their project

A user with the `project.data:write` permission passes valid parameters in the context of the
selected project. The bucket is created for this project and does not appear in the settings of
another project.

#### SC-bk1c — Write without permission

A user without the `project.data:write` permission calls `bucketCreate`. The command is rejected
before writing, the bucket does not exist, and the `bucketCreated` event is not published.

### BR-bk2v — Bucket parameters are validated and normalized before writing

After trimming and lower-casing, `bucketName` must be from 3 to 63 characters long, start and end
with a letter or digit, contain only `a-z`, `0-9`, `.`, and `-`, have no adjacent dots, not look
like an IPv4 address, and not start with the reserved prefix `xn--`. An optional `region` must match
the canonical AWS-style region format `[a-z]{2}(-gov)?-[a-z]+-[0-9]` and be at most 32 characters
long. `status` must be `active` or `archived`, `endpointUrl` a safe absolute HTTP(S) URL per a
separate rule, and `priority` an integer from 0 to 1000 inclusive. String values must be stored
after trimming. An invalid parameter must return a user error with the path of the original field
and `bucket: null`, and must not lead to a partial write.

#### SC-bk2w — Valid parameters are normalized

The command passes a name, region, status, and endpoint with surrounding whitespace and a valid
priority. The created bucket contains the normalized values and no surrounding whitespace.

#### SC-bk2x — Invalid priority

`priority` is fractional, negative, or greater than 1000. The result contains an error for the
`priority` field, the bucket is not created, and there is no event.

#### SC-bk2y — Empty or too long name

`bucketName` is empty after trimming or exceeds the allowed length. The result contains an error for
the `bucketName` field, and the bucket storage does not change.

### BR-bk6h — The object storage endpoint contains no credentials or ambiguous origin

A non-empty `endpointUrl` must be an absolute HTTP(S) URL with a host, without userinfo, query,
fragment, and control characters. The host must be converted to the canonical lower-case/IDNA form,
the default port removed, the path absent or `/`, and the trailing `/` removed. `https` is required,
except for an explicitly allowed internal development endpoint; loopback, link-local, and private
addresses must not be allowed for a publicly set endpoint. An invalid value must return
`INVALID_ENDPOINT_URL` before writing.

#### SC-bk6j — Canonical S3-compatible endpoint

An administrator passes an HTTPS endpoint with a mixed-case host, a default port, and `/`. The
stored endpoint has a canonical origin without credentials, query, or trailing `/`.

#### SC-bk6k — Endpoint with credentials

The URL contains userinfo, a query token, or a link-local host. The command returns
`INVALID_ENDPOINT_URL`, does not store the credential, and does not create a Bucket.

### BR-bk3n — Missing settings get canonical default values

In the absence of optional parameters, the bucket must get `region: us-east-1`, `status: active`,
`priority: 0`, and `endpointUrl: null`. A successful write must contain a new stable identifier and
the actual creation and modification timestamps. Default values must be applied within the same
atomic operation as the bucket creation.

#### SC-bk3p — Creation with minimal input

The command contains only a valid `bucketName`. The returned bucket belongs to the current project
and contains the canonical default region, status, priority, and nullable endpoint.

### BR-bk4e — An active bucket name is globally unique

A canonical `bucketName` must identify at most one non-deleted bucket in the whole service, since
the name addresses object storage regardless of tenant. Repeated or concurrent creation of a taken
name must return `ALREADY_EXISTS` for `bucketName` without revealing the owning project; at most one
command may commit the record.

#### SC-bk4f — The name is already taken

An active bucket with the same normalized name already exists. The new command gets
`ALREADY_EXISTS`, `bucket` is `null`, the existing bucket is not changed, and no new event is
published.

#### SC-bk4g — Concurrent creation of the same name

Two commands simultaneously create the same `bucketName`. Exactly one commits the bucket and
publishes the event, while the other gets a safe duplicate error without a partial write.

### BR-bk5t — Successful creation returns the bucket and publishes one event

After the bucket is atomically committed, the result must contain its ID and an empty `userErrors`.
Then the workflow must durably publish exactly one `bucketCreated` event with `bucketId` and
`projectId`, the context of the current organization and user, the subject of the created bucket,
and `emitKey: bucket:<bucketId>`. The `aggregate-mutation` audit envelope of version `1` must
describe the `bucketCreate` command, the `CREATE` action, and one create operation at position `0`.
If creation fails, the event must not be published.

#### SC-bk5u — Bucket created successfully

The record is committed. The payload contains the created bucket without user errors, and Events
receives one `bucketCreated` with the same tenant, actor, and bucket ID.

#### SC-bk5w — Publication failure after the write

The bucket is committed, but publication temporarily fails. Resuming the workflow does not create a
second bucket and publishes the event with the same durable identity before returning full success.

### BR-bk7m — bucketCreate registers a Bucket but does not create an external bucket

A successful local operation must create only the canonical record of a connection to an already
provisioned object storage. The workflow must not call S3 CreateBucket, change the bucket policy,
create credentials, or inspect the contents of the external bucket. Availability checks and
provisioning are separate operations; lack of network availability at registration time must not
change the atomicity of the local write.

#### SC-bk7n — Registering an unavailable endpoint

The parameters are syntactically safe, but the endpoint is temporarily unavailable. The Bucket is
registered without an external call, and the event describes only the local registration.

### BR-bk8p — Create retries have a limited semantic identity

A public start must use `time-window` idempotency of 5000 milliseconds with the tenant, the
`bucketCreate` operation, and the normalized input fields without actor, request ID, and timestamp.
An equivalent retry within the window must get the original result; after the window, a taken global
name must return the regular duplicate error. The same input from different tenants must not be
merged even though the name is globally unique.

#### SC-bk8q — Two quick create retries

The transport sends a normalized-identical command twice within five seconds. Both calls get one
workflow result, one record, and one event.
