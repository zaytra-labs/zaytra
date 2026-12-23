---
name: zaytra-notifications
description:
  "Send email (and SMS) from a Zaytra service: notification definitions and templates, enqueue from
  workflows, install and configure the zaytra-smtp App with a sender per key, and check deliveries
  in the database and Mailpit. Use when a Zaytra product must email users or subscribers. Only for
  customer projects, not for the Zaytra framework repository."
---

# Notifications in a Zaytra service

The `notifications` service owns delivery; a service contributes definitions and enqueues
occurrences. Last verified on `zaytra@0.1.0-beta.4` with `zaytra-smtp` and Mailpit (subscription
confirmation, incident opened, incident resolved). Read `zaytra-service` first. When a detail here
disagrees with the installed version, follow `zaytra-saas-app/references/versioning.md`.

## Scope: customer projects only

These skills are for projects built on Zaytra, never for the Zaytra framework itself. Before any
other step, check where you are:

- **Customer project** (go on): the root `package.json` lists `zaytra` in `dependencies` and the
  project has `zaytra.yml` and `specs/system/`.
- **Framework repository** (stop): the root `package.json` is `@zaytra/services` or has
  `workspaces`, or `packages/zaytra/package.json` exists. Do not apply this skill there; tell the
  user it only applies to customer projects and follow that repository's own `AGENTS.md`.

## 1. Definition

```ts
// services/status-pages/src/service.ts → contributions.notificationDefinitions
{
  key: "status-pages.subscription_confirm",       // exact service name + "." + snake_case
  title: "Confirm status page subscription",
  audience: "USER", optional: false,
  channels: ["EMAIL"], defaultChannels: ["EMAIL"],
  variables: [
    { path: "pageTitle", type: "STRING", required: true, description: "Status page title", example: "Acme status" },
    { path: "confirmUrl", type: "URL", required: true, description: "Confirmation link", example: "https://status.example.com/subscriptions/confirm?token=abc" },
  ],
  templates: [{
    channel: "EMAIL", locale: "en",
    subject: "Confirm your subscription to {{pageTitle}}",
    body: "<p>Confirm that you want incident updates from {{pageTitle}}:</p><p><a href=\"{{confirmUrl}}\">Confirm subscription</a></p>",
    plainText: "Confirm that you want incident updates from {{pageTitle}}: {{confirmUrl}}",
  }],
}
```

- The key prefix is the literal service name, hyphens included (`status-pages.`, not
  `status_pages.`); anything else stops bootstrap with `must be prefixed by its service`.
- Templates are Handlebars with `strict: true`: every variable used must be passed. Pass only
  declared variables.
- Write the definition inline (the CLI reads `contributions` statically).
- Helpers: `date` (value and an optional style `"datetime"`, `"date"` or `"time"`; the project's
  locale and time zone apply), `number`, `url`, `default`, `eq`, `and`, `or`, `not`, `uppercase`,
  `lowercase`, and the blocks `if` and `each`. A variable must not be named like a helper:
  `{{date}}` calls the `date` helper without a value and stops bootstrap with
  `INVALID_HELPER_ARGUMENTS`.
- A list is an `ARRAY` variable with `children` whose paths repeat the array path; inside
  `{{#each}}` the children are read by their own name:

  ```ts
  {
    path: "shifts", type: "ARRAY", required: true, description: "Shifts in the week",
    example: [{ day: "Mon, Dec 14", time: "09:00-17:00" }],
    children: [
      { path: "shifts.day", type: "STRING", required: true, description: "Local date" },
      { path: "shifts.time", type: "STRING", required: true, description: "Local time range" },
    ],
  },
  // body: "<ul>{{#each shifts}}<li>{{day}}, {{time}}</li>{{/each}}</ul>"
  ```

## 2. Enqueue

Either set `triggerEventType` on the definition, or enqueue after commit from a `@SideEffectStep`
(needed when the recipients are your own rows, like subscribers):

```ts
@SideEffectStep({
  timeoutMs: 10_000,
  retry: { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 },
})
private async notify(page: PageRow, subscriber: SubscriberRow): Promise<void> {
  const links = this.config.public_http;
  await this.broker.call("notifications.enqueue", {
    key: "status-pages.subscription_confirm",
    organizationId: subscriber.organizationId,
    projectId: subscriber.projectId,
    recipients: [{ email: subscriber.email }],
    data: { pageTitle: page.title, confirmUrl: confirmUrl(links, subscriber.confirmToken) },
    idempotencyKey: `subscription-confirm:${subscriber.id}`,
  });
}
```

- One `enqueue` per recipient when the data differs per recipient (unsubscribe links).
- `idempotencyKey` per occurrence and recipient, so a retried step never sends twice.
- Build absolute links from a configured base URL (`services.<name>.public_http.public_base_url` in
  `zaytra.yml`), never from the request.

## 3. Provider and sender, per project

Delivery needs two things in **each** project, both set through the Admin GraphQL gateway as a
project admin (headers `authorization`, `x-organization-id`, `x-project-name`):

```graphql
# 1. Install the SMTP App; poll until status is ACTIVE (it starts as INSTALLING,
#    and step 2 answers "Internal server error" until then).
mutation InstallSmtp {
  appInstallationCreate(input: { appCode: "zaytra-smtp" }) {
    appInstallation {
      id
      status
    }
    userErrors {
      code
      message
    }
  }
}
query SmtpInstallation($id: ID!) {
  appInstallation(id: $id) {
    status
  }
}

# 2. SMTP connection (Mailpit locally). It is ACTIVE at once.
mutation CreateSmtpConfiguration {
  smtpConfigurationCreate(
    input: {
      displayName: "Mailpit"
      provider: CUSTOM
      host: "127.0.0.1"
      port: 1025
      security: NONE
    }
  ) {
    smtpConfiguration {
      id
      status
    }
    userErrors {
      code
      message
    }
  }
}

# 3. A sender for every notification key that sends email.
mutation ConfigureNotifications($o: NotificationConfigurationUpdateInput!) {
  notificationConfigurationUpdate(operations: $o) {
    userErrors {
      code
      message
      field
    }
  }
}
# $o = { "channels": [ { "values": { "key": "status-pages.subscription_confirm", "channel": "EMAIL",
#        "enabled": true, "senderName": "Status", "senderEmail": "status@example.test" } }, ... ] }
```

| Delivery status                                              | Meaning                                                   |
| ------------------------------------------------------------ | --------------------------------------------------------- |
| BLOCKED_NO_PROVIDER                                          | no active SMTP App in the project; the enqueue path works |
| `FAILED_PERMANENT`, `last_error_code` `SMTP_SENDER_REQUIRED` | provider exists, no sender for this key (step 3)          |
| `ACCEPTED`, mail in Mailpit                                  | done                                                      |

Production uses the same steps with a real SMTP provider (`SENDGRID`, `GOOGLE_WORKSPACE`, ...,
`security: TLS`). Put the steps in the hand-over: customers must do them per project.

## 4. Check deliveries

```sql
select o.definition_key, d.status, d.last_error_code
from notifications.notification_deliveries d
join notifications.notification_occurrences o on o.id = d.occurrence_id
order by d.created_at desc limit 20;
```

`definition_key` lives on `notification_occurrences`, not on deliveries. Mailpit:
http://localhost:8025, API `GET /api/v1/search?query=to:<email>` and `GET /api/v1/message/<id>`
(fields `Subject`, `HTML`, `Text`). To follow a link from a mail in a test, take it from the `HTML`
part and HTML-unescape it.

## 5. Plain text

`subject` and `plainText` are rendered without HTML escaping, `body` with it. Put links in
`plainText` as `{{confirmUrl}}`; never put user HTML into `body` through `{{{triple}}}` braces.

## Checklist

- [ ] Keys prefixed with the exact service name; variables declared; English template with subject,
      HTML body and plain text.
- [ ] Enqueue in a `@SideEffectStep` with an idempotency key; links from configured base URL.
- [ ] Per project: SMTP App ACTIVE, SMTP connection, sender per key (documented for customers).
- [ ] Verified: delivery rows by key, the mail in Mailpit, its links work (from the HTML part).
