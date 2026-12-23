import {
  InactiveProjectNotificationsDocument,
  InactiveProjectPreviewDocument,
  NotificationDraftDocument,
  NotificationSettingsDocument,
  ProjectCreateDocument,
  ProjectStatus,
} from "../../../../../codegen/graphql.js";
import { auditScope } from "../../../../../fixtures/audit.js";
import { query, workflowHistory } from "../../../../../fixtures/database.js";
import { graphql } from "../../../../../fixtures/graphql.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { session } from "../../../../../fixtures/session.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

zaytraTest(
  {
    sc: ["SC-nd3d", "SC-gq46"],
    surfaces: ["Query.notificationPreview", "Mutation.notificationSendTest"],
    aspect: "auth-forbidden",
    title: "inactive projects cannot preview or send test notifications",
  },
  async ({ request, endpoints }) => {
    const { headers, organizationId, suffix } = await session(request, endpoints);
    const name = `inactive-${suffix}`;
    const created = await graphql(
      request,
      endpoints.gateway,
      ProjectCreateDocument,
      {
        input: { name, displayName: "Inactive", organizationId, status: ProjectStatus.Inactive },
      },
      headers,
    );
    expect(created.projectCreate.userErrors).toEqual([]);
    const { notificationPreview } = await graphql(
      request,
      endpoints.gateway,
      InactiveProjectPreviewDocument,
      {},
      { ...headers, "x-project-name": name },
    );
    const { notificationSendTest } = await graphql(
      request,
      endpoints.gateway,
      InactiveProjectNotificationsDocument,
      {},
      { ...headers, "x-project-name": name },
    );
    const userErrors = [
      {
        code: "NOTIFICATION_PROJECT_NOT_FOUND",
        message: "The project is unavailable for notifications",
      },
    ];
    expect(notificationPreview).toEqual({ preview: null, userErrors });
    expect(notificationSendTest).toEqual({ workflow: null, userErrors });
  },
);

zaytraTest(
  {
    sc: "SC-gq46",
    surfaces: ["Query.notificationPreview", "Mutation.notificationSendTest"],
    aspects: ["happy-path", "auth-forbidden"],
    title: "a viewer previews a draft that is neither stored nor sent, and cannot send a test",
  },
  async ({ request, endpoints }) => {
    const { owner, invite, project } = await membership(request, endpoints);
    const viewer = await memberSession(request, endpoints);
    await invite(viewer.user.email, (await project()).domain, "viewer");
    const headers = { ...owner.headers, authorization: viewer.headers.authorization };
    const key = "iam.auth.login_code";
    const stored = () =>
      graphql(request, endpoints.gateway, NotificationSettingsDocument, { key }, headers);
    const before = await stored();
    const { notificationPreview } = await graphql(
      request,
      endpoints.gateway,
      NotificationDraftDocument,
      { key, body: `<p>Draft ${owner.suffix}</p>` },
      headers,
    );
    expect(notificationPreview).toEqual({
      preview: { html: `<p>Draft ${owner.suffix}</p>`, subject: "Preview" },
      userErrors: [],
    });
    expect(await stored()).toEqual(before);

    const { notificationSendTest } = await graphql(
      request,
      endpoints.gateway,
      InactiveProjectNotificationsDocument,
      {},
      headers,
    );
    expect(notificationSendTest).toMatchObject({
      workflow: null,
      userErrors: [{ code: "FORBIDDEN" }],
    });
    const { projectId } = auditScope(owner);
    expect(
      await query(
        endpoints.databases.business,
        "SELECT id FROM notifications.notification_occurrences WHERE project_id = $1",
        [projectId],
      ),
    ).toEqual([]);
    expect(
      await query(
        endpoints.databases.zaytra_dbos,
        `SELECT workflow_uuid FROM ${workflowHistory} w
         WHERE attributes->>'zaytraOperation' LIKE 'notifications.%' AND inputs LIKE $1`,
        [`%${projectId}%`],
      ),
    ).toEqual([]);
  },
);
