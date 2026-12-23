import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { AdminContextClaims } from "@zaytra/request-context";
import * as runtime from "@zaytra/service-runtime";
import { hashPassword } from "better-auth/crypto";
import { graphql } from "graphql";
import type { Kernel } from "../kernel/Kernel.js";
import type { BaseScript } from "../kernel/BaseScript.js";
import type { IamKernelServices } from "../kernel/types.js";
import type { ServiceContext } from "../context/index.js";
import type { Tokens } from "./support/realmHttp.js";
import type { RealmDatabase } from "./support/realmDatabase.js";
import type { UserUpdateProfileWorkflowInput } from "../workflows/user-update-profile/dto/index.js";

// Only the DBOS checkpoints are absent. A transactional step still runs in one transaction of the
// service, and the scripts, the command receipts and the grant checks use PostgreSQL.
type Transactions = { run<T>(work: () => Promise<T>): Promise<T> };
const direct = () => () => {};
jest.unstable_mockModule("@zaytra/service-runtime", () => ({
  ...runtime,
  retryDurableOperation: (work: () => Promise<unknown>) => work(),
  BrokerWorkflows: class {
    constructor(readonly broker: unknown) {}
  },
  Workflow: direct,
  WorkflowStep: direct,
  SideEffectStep: direct,
  commitWorkflowCompensations: () => {},
  createTransactionalStep:
    ({ txManager }: { txManager: (self: unknown) => Transactions }): MethodDecorator =>
    (_target, _key, descriptor: PropertyDescriptor) => {
      const perform = descriptor.value;
      descriptor.value = function (this: unknown, ...args: unknown[]) {
        return txManager(this).run(() => perform.apply(this, args));
      };
    },
}));
jest.unstable_mockModule("../kernel/Kernel.js", () => ({ Kernel: Symbol("Kernel") }));

const { UserUpdateProfileWorkflow } =
  await import("../workflows/user-update-profile/UserUpdateProfileWorkflow.js");
const { userUpdateProfileInputSchema } =
  await import("../workflows/user-update-profile/dto/index.js");
const { runWithContext } = await import("../context/index.js");
const { Loader } = await import("../loaders/Loader.js");
const { adminSchema } = await import("./support/adminSchema.js");
const { platformSettings, realmDatabase } = await import("./support/realmDatabase.js");
const { oauth, realmHttp } = await import("./support/realmHttp.js");

const url = process.env.IAM_CREDENTIAL_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
jest.setTimeout(30000);

const schema = adminSchema();
const profileFields = `id email firstName lastName locale avatar { id }`;
const update = `mutation Update($profile: UserUpdateProfileInput!) {
  userUpdate(operations: { profile: $profile }) {
    user { ${profileFields} }
    userErrors { code field }
  }
}`;

integration("The current platform user in PostgreSQL", () => {
  // Password sign-ins are limited per address, so every test has its own two users.
  let users = 0;
  let first: string;
  let second: string;
  const password = "original-password";
  let fixture: RealmDatabase;
  let server: Awaited<ReturnType<typeof realmHttp>>;
  let login: ReturnType<typeof oauth>;
  let passwordHash: string;
  let media: string[];
  let admitted: string[];

  beforeAll(async () => {
    fixture = await realmDatabase(url!);
    server = await realmHttp(fixture, { settings: platformSettings() });
    login = oauth(server.app, server.platform);
    passwordHash = await hashPassword(password);
  });
  beforeEach(async () => {
    media = [];
    admitted = [];
    first = "profile_user-" + ++users;
    second = "profile_user-" + ++users;
    for (const id of [first, second]) {
      await fixture.pool.query(
        "INSERT INTO iam.auth_user (id,realm_id,email,email_verified) VALUES ($1,$2,$3,true)",
        [id, server.realmId, id + "@example.test"],
      );
      await fixture.pool.query("INSERT INTO iam.platform_user(id,realm_id) VALUES ($1,$2)", [
        id,
        server.realmId,
      ]);
      await fixture.pool.query(
        "INSERT INTO iam.auth_account (id,user_id,account_id,provider_id,password,realm_id) VALUES ($1,$1,$1,'credential',$2,$3)",
        [id, passwordHash, server.realmId],
      );
    }
  });
  afterAll(async () => {
    await server?.close();
    await fixture?.close();
  });

  const signIn = (id: string) => login.signIn(id + "@example.test", password);
  const globalId = (id: string) => encodeGlobalIdByType(id, GlobalIdEntity.User);
  const row = async (id: string) =>
    (
      await fixture.pool.query(
        `SELECT p.first_name, p.last_name, p.locale, p.avatar_file_id, p.avatar_attachment_id,
           u.updated_at
         FROM iam.platform_user p JOIN iam.auth_user u USING (realm_id, id) WHERE p.id=$1`,
        [id],
      )
    ).rows[0];

  /** The claims that IAM itself issues for this access token. */
  async function admit({ access_token }: Tokens): Promise<AdminContextClaims> {
    const response = await server.resolve(access_token);
    expect(response.statusCode).toBe(200);
    return response.json().result;
  }

  /** The Admin subgraph and the profile workflow for one verified caller. */
  function client(claims: AdminContextClaims, commandId: string = randomUUID()) {
    const repository = {
      ...server.kernel.repository,
      commandResults: new runtime.CommandResults("iam", server.kernel.repository.txManager),
    };
    const logger = { ...runtime.consoleLogger, error: () => {} };
    const services = { ...server.kernel, repository, logger } as unknown as IamKernelServices;
    const broker = {
      async call(action: string, input: { fileId: string }) {
        media.push(action + "/" + input.fileId);
        return { success: true, code: "LINKED" };
      },
      runWorkflow(
        name: string,
        input: UserUpdateProfileWorkflowInput,
        command: { actorId: string; resourceId: string },
        options: { adminContext: AdminContextClaims },
      ) {
        expect(name).toBe("iam.userUpdateProfile");
        admitted.push(command.actorId, command.resourceId);
        return updateProfile(input, options.adminContext);
      },
    };
    const kernel = {
      ...services,
      getServices: () => ({ broker }),
      runScript: <TParams, TResult>(
        Script: new (services: IamKernelServices) => BaseScript<TParams, TResult>,
        params: TParams,
      ) => new Script(services).run(params),
      runWithWorkflowContext: (
        context: object,
        work: () => Promise<unknown>,
        execution?: runtime.WorkflowExecutionContext,
      ) =>
        runWithContext(
          { ...context, loaders: {}, workflowAuthorization: execution?.authorization } as never,
          work,
        ),
    } as unknown as Kernel;
    // The broker binds the authority of an account workflow from the verified claims.
    const updateProfile = (
      input: UserUpdateProfileWorkflowInput,
      { user, sessionId, grant }: AdminContextClaims,
    ) =>
      new UserUpdateProfileWorkflow(broker as never, kernel).run(input, {
        callerService: "iam",
        scope: { kind: "instance", instanceId: "test" },
        authorization: {
          kind: "account",
          mode: "TENANT",
          subject: user.id,
          sessionId,
          grant,
          admittedAt: Date.now(),
        },
        commandId,
        requestHash: "a".repeat(64),
      });
    return {
      query(source: string, variableValues?: Record<string, unknown>) {
        const context = {
          requestId: randomUUID(),
          requestTimestamp: Date.now(),
          currentUser: { id: claims.user.id, sessionId: claims.sessionId, data: null },
          adminContext: claims,
          kernel,
          loaders: new Loader(repository as never, claims.organizationId),
        } as unknown as ServiceContext;
        return runWithContext(context, () =>
          graphql({ schema, contextValue: context, source, variableValues }),
        );
      },
    };
  }

  it("SC-qbdx returns exactly the user of the live session", async () => {
    const [one, two] = [await signIn(first), await signIn(second)];
    const claims = await admit(one);
    const query = `{ me: currentUser { ${profileFields} } again: currentUser { id } }`;
    expect(await client(claims).query(query)).toEqual({
      data: {
        me: {
          id: globalId(first),
          email: first + "@example.test",
          firstName: null,
          lastName: null,
          locale: null,
          avatar: null,
        },
        again: { id: globalId(first) },
      },
    });
    expect((await client(await admit(two)).query("{ currentUser { id } }")).data).toEqual({
      currentUser: { id: globalId(second) },
    });
    // The selection of a tenant has no part in the identity.
    const selected = { ...claims, organizationId: randomUUID() };
    expect((await client(selected).query("{ currentUser { id } }")).data).toEqual({
      currentUser: { id: globalId(first) },
    });
    // A session of another user, or a closed one, identifies nobody.
    await fixture.pool.query("DELETE FROM iam.auth_session WHERE id=$1", [claims.sessionId]);
    expect((await server.resolve(one.access_token)).statusCode).toBe(401);
    expect((await server.resolve(two.access_token)).statusCode).toBe(200);
    const fields = Object.keys(
      (schema.getType("User") as unknown as { getFields(): object }).getFields(),
    );
    expect(fields.filter((name) => /admin|operator|role|owner/iu.test(name))).toEqual([]);
  });

  it("SC-m362 SC-aszq separates a missing user from a failure to read the user", async () => {
    const claims = await admit(await signIn(first));
    const run = client(claims).query;
    const query = "{ viewer: currentUser { id email firstName } }";
    expect((await run(query)).data).toMatchObject({ viewer: { email: first + "@example.test" } });
    await fixture.pool.query("ALTER VIEW iam.platform_identity RENAME TO platform_identity_off");
    try {
      const failed = await run(query);
      expect(failed.data).toEqual({ viewer: null });
      expect(failed.errors).toHaveLength(1);
      expect(failed.errors![0]!.path).toEqual(["viewer"]);
    } finally {
      await fixture.pool.query("ALTER VIEW iam.platform_identity_off RENAME TO platform_identity");
    }
    await fixture.pool.query("DELETE FROM iam.auth_user WHERE id=$1", [first]);
    expect(await run(query)).toEqual({ data: { viewer: null } });
  });

  it("SC-up11 SC-up13 changes only the passed fields of the signed-in user", async () => {
    const tokens = await signIn(first);
    const claims = await admit(tokens);
    const displayName = async () => {
      const response = await server.app.send({
        method: "GET",
        url: server.platform.base + "/oauth2/userinfo",
        headers: { authorization: "Bearer " + tokens.access_token },
      });
      expect(response.statusCode).toBe(200);
      return response.json().name;
    };
    expect(await displayName()).toBe("");
    const avatar = randomUUID();
    const created = await client(claims).query(update, {
      profile: { firstName: " Ada ", lastName: "Byron", locale: "de", avatarId: avatar },
    });
    expect(created).toMatchObject({ data: { userUpdate: { userErrors: [] } } });
    const partial = await client(claims).query(update, { profile: { firstName: "Augusta" } });
    expect(partial).toEqual({
      data: {
        userUpdate: {
          user: {
            id: globalId(first),
            email: first + "@example.test",
            firstName: "Augusta",
            lastName: "Byron",
            locale: "de",
            avatar: { id: encodeGlobalIdByType(avatar, GlobalIdEntity.File) },
          },
          userErrors: [],
        },
      },
    });
    expect(await displayName()).toBe("Augusta Byron");
    expect(admitted).toEqual([first, first, first, first]);
    expect(media).toEqual(["media.fileLink/" + avatar]);
    expect(await row(second)).toMatchObject({ first_name: null, last_name: null, locale: null });
    // The picture of a sign-in provider is not a file in Media.
    await fixture.pool.query(
      "UPDATE iam.platform_user SET social_image='https://images.example.test/a.png' WHERE id=$1",
      [second],
    );
    const other = client(await admit(await signIn(second))).query;
    expect((await other("{ currentUser { avatar { id } } }")).data).toEqual({
      currentUser: { avatar: null },
    });
  });

  it("SC-up18 SC-up2n changes nothing for a deleted account or one without a profile", async () => {
    const change = { profile: { firstName: "Ada", avatarId: randomUUID() } };
    const deleted = client(await admit(await signIn(first))).query;
    await fixture.pool.query("DELETE FROM iam.auth_user WHERE id=$1", [first]);
    expect(await deleted(update, change)).toEqual({
      data: { userUpdate: { user: null, userErrors: [{ code: "UNAUTHENTICATED", field: null }] } },
    });
    const incomplete = client(await admit(await signIn(second))).query;
    await fixture.pool.query("DELETE FROM iam.platform_user WHERE id=$1", [second]);
    expect(await incomplete(update, change)).toEqual({
      data: { userUpdate: { user: null, userErrors: [{ code: "NOT_FOUND", field: ["userId"] }] } },
    });
    expect(media).toEqual([]);
  });

  it("SC-k5df stores a normalized locale and refuses one outside the registry", async () => {
    const { query } = client(await admit(await signIn(first)));
    const saved = await query(update, { profile: { locale: "pt_BR" } });
    expect(saved).toMatchObject({
      data: { userUpdate: { user: { locale: "pt_BR" }, userErrors: [] } },
    });
    const stored = await row(first);
    expect(stored.locale).toBe("pt-BR");
    const refused = await query(update, { profile: { locale: "uk_UA", avatarId: randomUUID() } });
    expect(refused.data).toBeUndefined();
    expect(refused.errors![0]!.message).toContain('"uk_UA" does not exist in "LocaleCode" enum');
    // Another caller of the workflow passes the code as text.
    const parse = (locale: string) => userUpdateProfileInputSchema.safeParse({ locale });
    expect(parse("PT-br").data).toEqual({ locale: "pt-BR" });
    expect(parse("uk-ua").error!.issues).toMatchObject([{ path: ["locale"] }]);
    expect(await row(first)).toEqual(stored);
    expect(media).toEqual([]);
  });

  it("SC-up22 keeps every previous value when a part of the update cannot be stored", async () => {
    const claims = await admit(await signIn(first));
    await client(claims).query(update, { profile: { firstName: "Ada", lastName: "Byron" } });
    const stored = await row(first);
    // The names are already written when the database refuses the avatar.
    await fixture.pool.query(`
      CREATE FUNCTION iam.refuse_avatar() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'avatar refused'; END $$;
      CREATE TRIGGER refuse_avatar AFTER UPDATE OF avatar_file_id ON iam.platform_user
        FOR EACH ROW WHEN (NEW.avatar_file_id IS NOT NULL) EXECUTE FUNCTION iam.refuse_avatar()`);
    const commandId = randomUUID();
    const change = {
      profile: { firstName: "Augusta", lastName: "King", locale: "de", avatarId: randomUUID() },
    };
    try {
      const failed = await client(claims, commandId).query(update, change);
      expect(failed.errors).toHaveLength(1);
      expect(await row(first)).toEqual(stored);
    } finally {
      await fixture.pool.query("DROP FUNCTION iam.refuse_avatar() CASCADE");
    }
    // The failed attempt left no receipt either, so the same command can still apply.
    await client(claims, commandId).query(update, change);
    expect(await row(first)).toMatchObject({ first_name: "Augusta", locale: "de" });
  });
});
