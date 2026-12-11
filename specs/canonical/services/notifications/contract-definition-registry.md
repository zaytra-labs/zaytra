---
id: "nd7r"
type: contract
title: Notification definition registry
status: draft
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
implementation:
  - services/notifications/src/infrastructure/templates/TemplateDefinitionRegistry.ts
  - services/notifications/src/infrastructure/templates/DefinitionDataSchema.ts
  - services/notifications/src/infrastructure/templates/ProjectEnvelope.ts
  - services/notifications/src/scripts/deliveries/MaterializeNotificationScript.ts
  - services/notifications/src/workflows/MaterializationWorkflowBase.ts
  - services/notifications/src/actions/NotificationBrokerActions.ts
  - packages/service-config/src/declaration.ts
  - services/notifications/src/infrastructure/templates/HandlebarsTemplateEngine.ts
  - services/notifications/src/infrastructure/templates/NotificationTemplateRenderer.ts
tags:
  - notifications
  - registry
---

## Requirements

### BR-nd1k — Definitions are declared by owner services

The notification definition registry must consist only of the definitions that configured services
declare in `contributions.notificationDefinitions` of their runtime declaration. A definition key
must start with the name of the service that declared it and a dot, for example
`iam.auth.login_code`. Notifications must not contain its own catalog of definitions. A duplicate
key or a key without the owner service prefix must stop Notifications startup.

#### SC-nd1a — A service definition appears in the registry

The `iam` service declares the definition `iam.auth.login_code`. After Notifications starts, the
Admin API definitions query returns this definition with the audience, channels, and variables from
the declaration.

#### SC-nd1b — A key of another service is rejected

The `beta` service declares a definition with the key `alpha.auth.code`. Notifications does not
start and reports that the key must have the `beta` service prefix.

### BR-nd5s — A definition contains default templates

Each definition must declare at least one template for the `en` locale for each allowed channel.
Default templates must pass the same variable check as project templates; a definition without a
template for an allowed channel or with an invalid template must stop Notifications startup. The
`USER` audience denotes end users of the application realm, and the `STAFF` audience denotes
recipients configured by the project.

#### SC-nd5a — Template for an allowed channel is missing

A definition allows the EMAIL and SMS channels but declares only an EMAIL template. Notifications
does not start and reports that the SMS template for the `en` locale is missing.

### BR-nd2m — Only the owner can enqueue a notification

The `notifications.enqueue` action must accept only the key of a definition declared by the calling
service, and only for a project of the organization from the request. The channels specified by the
caller must be among the definition's allowed channels. The data is validated against the definition
contract according to rule BR-nd6c.

#### SC-nd2a — Another service enqueues an IAM notification

The `media` service calls `notifications.enqueue` with the key `iam.auth.login_code`. The action is
rejected, and the delivery workflow is not started.

### BR-nd3p — Notifications adds project information

Notifications must itself load the notification's project profile with the
`project.getProjectProfile` action and add a `project` object to the validated data of each
notification: the identifier, display name, default locale, time zone, contact email, first phone
number, company address, brand colors and tagline, and social profiles. Producers must not pass
`project`; definitions cannot declare variables under `project`. A failure of the profile call must
be retried; a missing project, a project of another organization, or a profile that cannot be shown
in a notification must fail the notification enqueue immediately, without retries.

#### SC-nd3a — The template uses the project name

IAM enqueues `iam.auth.login_code` with the `application` and `authentication` data. The rendered
email contains the display name of the project specified in the request, even though IAM did not
pass it.

#### SC-nd3b — The template shows the project brand and contacts

The project has a stored phone number and an Instagram link. The email template uses `project.phone`
and iterates over `project.socialLinks`. The rendered email contains the project phone number and
the Instagram link, even though the producer did not pass them.

#### SC-nd3c — A transient profile loading failure is retried

The first `project.getProjectProfile` call during notification enqueue fails with a broker network
error. Notifications retries the call, gets the profile, and creates the notification deliveries.

### BR-nd6c — Data is validated by the strict definition contract

The definition variables must be the complete contract of its data: Notifications must reject data
with a path that the definition does not declare (except for `prefix.*` subtrees), without a
required variable, or with a value of the wrong type. The `DATE` type accepts an ISO-8601 instant
with an offset, `URL` an absolute http(s) URL, `EMAIL` an email address, `PHONE` an E.164 number,
and `ARRAY` with child variables an array of objects made of those variables. The contract is
checked once for each notification, after checking whether the definition is enabled: the data of a
disabled optional definition is not checked. Invalid data of one definition of an event must skip
only that notification with the reason `INVALID_DATA`, and the other definitions of the same event
must be delivered. A notification enqueued by the `notifications.enqueue` action with invalid data
must not create deliveries.

#### SC-nd6a — An extra field is rejected

IAM enqueues `iam.auth.login_code` with data in which, besides `authentication.otp`, the field
`authentication.debug` is passed. Notifications does not create deliveries, and the enqueue workflow
fails with the error `NOTIFICATION_DATA_INVALID`.

#### SC-nd6b — Invalid data of one definition does not affect others

An event triggers two definitions. The data fails the contract of the first definition and passes
the contract of the second. The first notification is skipped with the reason `INVALID_DATA`, and
the second is delivered.

### BR-nd7v — Preview and test sending use sample data

Template preview and test sending must render the definition's sample data with the project's real
`project` object; the client does not pass data. The sample is built from the `example` values of
the variables, and for a variable without an example, from a typical value of its type; an array
contains two elements, and optional variables are filled in. A sample that fails the definition
contract must stop Notifications startup. A test send of a definition with the `STAFF` audience must
go to the entered address, not to the configured recipients. The phone number of a test SMS must be
an E.164 number according to the numbering plan of its country.

#### SC-nd7a — Preview without client data

An administrator opens the preview of the `iam.auth.login_code` template. The response contains an
email with the code from the definition sample and the project display name, even though the request
contained no data.

#### SC-nd7b — A staff notification test goes to the entered address

A definition with the `STAFF` audience has two configured recipients. An administrator sends a test
to `qa@example.com`. One delivery to `qa@example.com` is created, and the configured recipients
receive no email.

### BR-nd9e — Template values are escaped only in HTML

Rendering must escape interpolated values as HTML only in the HTML body of an email. The email
subject, the plain-text part of an email and the SMS body must contain the values as they are,
without HTML entities. The plain-text part generated from the HTML body when a template has no
plain-text source must not contain HTML entities either: every named and numeric HTML5 entity is
decoded exactly once, and text that only looks like an entity stays as it is.

#### SC-nd9a — A link in the plain-text part of an email stays usable

A template renders the link `https://app.example/verify?token=a1&next=/home` and the project name
`Tom & Jerry` in the subject, the HTML body and the plain-text part. The HTML body contains the
escaped values; the subject is `Welcome to Tom & Jerry` and the plain-text part contains the link
character for character.

#### SC-nd9b — An SMS contains the values as they are

An SMS template renders the project name `Tom & Jerry` and a link with query parameters. The SMS
text contains `Tom & Jerry` and the link without `&amp;` or `&#x3D;`.

### BR-nd4q — The retention period is defined by the definition

Data snapshots and the rendered content of a notification must be cleaned up according to the
retention period of its definition. A definition without its own period keeps the snapshot for 30
days and the rendered content for 24 hours; the same period applies to notifications of definitions
that are no longer in the registry.

Cleanup runs at most once per 15-minute period. A completed period must not run again, including
after the DBOS history of its workflow is deleted.

#### SC-nd4a — Short retention period for a login code

The definition `iam.auth.login_code` declares a snapshot retention of 7 days and a rendered content
retention of 1 hour. 2 hours after delivery, the rendered content is deleted, while the email
snapshot of a definition without its own period is kept.

#### SC-nd4b — A cleanup period is not repeated after the history is deleted

Cleanup for the 12:00–12:15 period has run, and the history of its workflow is deleted. The next
scheduler tick in the same period does not run the cleanup again.
