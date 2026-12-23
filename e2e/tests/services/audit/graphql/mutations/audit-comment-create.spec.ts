import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import {
  ActivityPageDocument,
  CommentDetailsDocument,
  ExternalFileDocument,
  type AuditCommentCreateInput,
} from "../../../../../codegen/graphql.js";
import { auditScope, cdnRule, globalId, siblingProject } from "../../../../../fixtures/audit.js";
import { query } from "../../../../../fixtures/database.js";
import { graphql, graphqlResponse } from "../../../../../fixtures/graphql.js";
import { memberSession, membership } from "../../../../../fixtures/membership.js";
import { session } from "../../../../../fixtures/session.js";
import { expect, zaytraTest } from "../../../../../fixtures/testing.js";

const surface = "Mutation.auditCommentCreate";

/** The comment operations of one session in its selected project. */
function comments(
  request: APIRequestContext,
  { gateway, databases }: { gateway: string; databases: { business: string } },
  owner: Awaited<ReturnType<typeof session>>,
  headers: Record<string, string> = owner.headers,
) {
  return {
    create: async (input: Partial<AuditCommentCreateInput>) =>
      (
        await graphql(
          request,
          gateway,
          CommentDetailsDocument,
          {
            input: {
              clientMutationId: randomUUID(),
              entityId: owner.project.id,
              message: "Reviewed",
              ...input,
            },
          },
          headers,
        )
      ).auditCommentCreate,
    log: async (entityId: string = owner.project.id) =>
      (
        await graphql(request, gateway, ActivityPageDocument, { entityId, first: 100 }, headers)
      ).auditActivityLog.edges.flatMap(({ node }) =>
        node.__typename === "AuditComment" ? [node] : [],
      ),
    stored: () =>
      query(
        databases.business,
        "SELECT * FROM audit.audit_comments WHERE project_id=$1 ORDER BY id",
        [auditScope(owner).projectId],
      ),
  };
}

zaytraTest(
  {
    sc: ["SC-k5v8", "SC-b9h3", "SC-a7d5"],
    surface,
    aspects: ["happy-path", "auth-forbidden"],
    title: "a comment keeps its typed entity, its trimmed text and the author of the session",
  },
  async ({ request, endpoints }) => {
    const { owner, invite, project } = await membership(request, endpoints);
    const own = comments(request, endpoints, owner);
    const { fileCreate } = await graphql(
      request,
      endpoints.gateway,
      ExternalFileDocument,
      {
        externalId: randomUUID(),
        name: "commented.png",
        url: "https://example.com/commented.png",
      },
      owner.headers,
    );
    expect(fileCreate.userErrors).toEqual([]);
    const file = fileCreate.file!;
    const { comment, userErrors } = await own.create({
      entityId: file.id,
      message: " \n\t Checked the  source \n ",
    });
    expect(userErrors).toEqual([]);
    expect(comment).toMatchObject({
      message: "Checked the  source",
      entity: { type: "File", id: file.id },
      author: { type: "USER", id: owner.user.id, user: { id: owner.user.id } },
    });
    expect(await own.stored()).toMatchObject([
      {
        entity_type: "File",
        entity_id: decodeGlobalIdByType(file.id, GlobalIdEntity.File),
        author_user_id: decodeGlobalIdByType(owner.user.id, GlobalIdEntity.User),
        message: "Checked the  source",
      },
    ]);
    expect(await own.log(file.id)).toMatchObject([
      {
        id: comment!.id,
        message: comment!.message,
        createdAt: comment!.createdAt,
        entity: comment!.entity,
        author: { type: "USER", id: owner.user.id },
      },
    ]);
    expect(await own.log()).toEqual([]);

    const viewer = await memberSession(request, endpoints);
    await invite(viewer.user.email, (await project()).domain, "viewer");
    const { body } = await graphqlResponse(
      request,
      endpoints.gateway,
      CommentDetailsDocument,
      { input: { clientMutationId: randomUUID(), entityId: file.id, message: "Denied" } },
      { ...owner.headers, authorization: viewer.headers.authorization },
    );
    expect(body?.data ?? null).toBeNull();
    expect(body?.errors).toMatchObject([{ extensions: { code: "FORBIDDEN" } }]);
    expect(await own.stored()).toHaveLength(1);
  },
);

zaytraTest(
  {
    sc: ["SC-r8f2", "SC-f3j8"],
    surface,
    aspects: ["validation", "tenant-isolation"],
    title: "an invalid ID, an unavailable target and a text outside the limits create no comment",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const stranger = await session(request, endpoints);
    const own = comments(request, endpoints, owner);
    for (const [input, code, field] of [
      [{ entityId: "corrupted" }, "INVALID_ID", "entityId"],
      [{ entityId: auditScope(owner).projectId }, "INVALID_ID", "entityId"],
      [
        { entityId: Buffer.from("gid://other/Product/1").toString("base64url") },
        "INVALID_ID",
        "entityId",
      ],
      [{ entityId: stranger.project.id }, "INVALID_TARGET", "entityId"],
      [{ entityId: globalId(cdnRule()) }, "INVALID_TARGET", "entityId"],
      [{ message: "" }, "COMMENT_EMPTY", "message"],
      [{ message: " \n\t " }, "COMMENT_EMPTY", "message"],
      [{ message: "a".repeat(5001) }, "COMMENT_TOO_LONG", "message"],
      [{ clientMutationId: "  " }, "INVALID_KEY", "clientMutationId"],
      [{ clientMutationId: "k".repeat(129) }, "INVALID_KEY", "clientMutationId"],
    ] as const) {
      expect(await own.create(input), code).toMatchObject({
        comment: null,
        userErrors: [{ code, field: ["input", field] }],
      });
    }
    expect(await own.stored()).toEqual([]);
    expect(await comments(request, endpoints, stranger).stored()).toEqual([]);

    const longest = await own.create({ message: ` ${"a".repeat(5000)} ` });
    expect(longest.userErrors).toEqual([]);
    expect(longest.comment!.message).toHaveLength(5000);
  },
);

zaytraTest(
  {
    sc: ["SC-m7q4", "SC-v9s2"],
    surface,
    aspect: "idempotency",
    title: "one client mutation ID creates one comment and refuses other content or another author",
  },
  async ({ request, endpoints }) => {
    const { owner, invite, project } = await membership(request, endpoints);
    const own = comments(request, endpoints, owner);
    const clientMutationId = randomUUID();
    const input = { clientMutationId, message: "Approved" };
    const answers = await Promise.all([own.create(input), own.create(input)]);
    answers.push(
      await own.create({ clientMutationId: ` ${clientMutationId} `, message: "Approved " }),
    );
    const [first] = answers;
    expect(first!.userErrors).toEqual([]);
    for (const answer of answers) {
      expect(answer).toEqual(first);
    }
    const stored = await own.stored();
    expect(stored).toHaveLength(1);

    const colleague = await memberSession(request, endpoints);
    await invite(colleague.user.email, (await project()).domain, "manager");
    const other = comments(request, endpoints, owner, {
      ...owner.headers,
      authorization: colleague.headers.authorization,
    });
    for (const answer of [
      await own.create({ ...input, message: "Rejected" }),
      await own.create({ ...input, entityId: globalId(cdnRule()) }),
      await other.create(input),
    ]) {
      expect(answer).toMatchObject({
        comment: null,
        userErrors: [{ code: "IDEMPOTENCY_CONFLICT" }],
      });
    }
    expect(await own.stored()).toEqual(stored);
    expect((await own.log()).map(({ id, message }) => ({ id, message }))).toEqual([
      { id: first!.comment!.id, message: "Approved" },
    ]);

    // The key belongs to one project, so a sibling project can use it for its own comment.
    const sibling = await siblingProject(request, endpoints.gateway, owner);
    const separate = await comments(request, endpoints, sibling).create(input);
    expect(separate.userErrors).toEqual([]);
    expect(separate.comment!.id).not.toBe(first!.comment!.id);
  },
);

zaytraTest(
  {
    sc: "SC-c4n7",
    surface,
    aspect: "auth-forbidden",
    title: "the storage refuses to change or delete a comment and the log keeps the original",
  },
  async ({ request, endpoints }) => {
    const owner = await session(request, endpoints);
    const own = comments(request, endpoints, owner);
    const { comment } = await own.create({ message: "Original" });
    const stored = await own.stored();
    const logged = await own.log();
    expect(logged).toMatchObject([{ id: comment!.id, message: "Original" }]);
    for (const sql of [
      "UPDATE audit.audit_comments SET message='Changed' WHERE id=$1",
      "UPDATE audit.audit_comments SET author_user_id='other' WHERE id=$1",
      "UPDATE audit.audit_comments SET entity_id='other' WHERE id=$1",
      "UPDATE audit.audit_comments SET created_at=now() WHERE id=$1",
      "DELETE FROM audit.audit_comments WHERE id=$1",
    ]) {
      const failure = await query(endpoints.databases.business, sql, [stored[0].id]).then(
        () => null,
        (error: { code?: string }) => error.code,
      );
      expect(failure, sql).toBe("55000");
    }
    expect(await own.stored()).toEqual(stored);
    expect(await own.log()).toEqual(logged);
  },
);
