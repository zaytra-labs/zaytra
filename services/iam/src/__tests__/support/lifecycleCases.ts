import { expect, it } from "@jest/globals";
import { v7 } from "uuid";
import { sql } from "drizzle-orm";
import { CommandResults } from "@zaytra/service-runtime";
import { initialInstancePolicy, type InstancePolicy } from "@zaytra/service-config/platform";
import type { Kernel } from "../../kernel/Kernel.js";
import { transition } from "../../services/lifecycle/transitions.js";
import { admission } from "../../repositories/lifecycle/admission.js";
import { lifecycleInput } from "../../services/lifecycle/contracts.js";
import { currentSettings, installSettings } from "../../repositories/organization/instance.js";
import { OrganizationCreateScript } from "../../workflows/organization-create/scripts/OrganizationCreateScript.js";
import { contend, seed, storage } from "./rbacStorage.js";
import { tenantExecution } from "./workflowExecution.js";
import type { StorageSetup } from "./authorizationReads.js";

export function lifecycleCases(setup: StorageSetup) {
  it("SC-od11 SC-od12 SC-od13 SC-od15 SC-od17 requires a verified owner and the exact handle", async () => {
    const { store } = setup();
    const f = await seed(store.db);
    const kernel = {
      repository: {
        ...store.services.repository,
        commandResults: new CommandResults("iam", store.tx),
      },
      applicationTokenValidation: { verifyWorkflowGrant: async () => true },
    } as unknown as Kernel;
    const remove = (userId: string, handle = f.org, org = f.org) =>
      store.tx.run(() =>
        transition(
          kernel,
          lifecycleInput(
            "test",
            tenantExecution(userId, org).authorization,
            { kind: "delete", organizationId: f.org, handle },
            v7(),
          ),
        ),
      );
    await store.observeChanges("unchanged", async () => {
      expect(await remove(f.second)).toEqual({ result: { error: "FORBIDDEN" } });
      expect(await remove(f.owner, f.org, f.other)).toEqual({ result: { error: "FORBIDDEN" } });
      expect(await remove(f.owner, " " + f.org)).toEqual({ result: { error: "INVALID_HANDLE" } });
    });
    const verified = (state: boolean) =>
      store.db.execute(sql`UPDATE iam.auth_user
      SET email_verified=${state} WHERE id=${f.owner}`);
    await verified(false);
    expect(await remove(f.owner)).toEqual({ result: { error: "FORBIDDEN" } });
    await verified(true);
    expect(await remove(f.owner)).toMatchObject({
      result: { state: "PENDING_DELETION", lifecycleGeneration: 1 },
      fact: {
        source: "TENANT",
        actor: f.owner,
        event: {
          eventType: "organization.deletionRequested",
          payload: { ownerUserId: f.owner },
        },
      },
    });
    expect(await store.organization.findById(f.org)).toBeNull();
    expect(await store.project.getByIds([f.p, f.q], f.org)).toEqual([]);
    const owned = await store.db.execute(sql`SELECT FROM iam.organization_member
      WHERE organization_id=${f.org} AND user_id=${f.owner} AND is_owner`);
    expect(owned.rows).toHaveLength(1);
    expect(await admission(store.db, { organizationId: f.other, projectId: f.r })).toBe("allowed");
    expect(await store.organization.findById(f.other)).not.toBeNull();
  });

  it("SC-tl13 SC-is11 observes registration changes across IAM restarts under the capacity lock", async () => {
    const { store, pool } = setup();
    const f = await seed(store.db);
    const instance = "test";
    const original = await currentSettings(store.db, instance);
    const install = (revision: number, patch: Partial<InstancePolicy>) =>
      installSettings(
        store.tx.getConnection(),
        {
          instance,
          revision: original.revision + revision,
          settings: { ...initialInstancePolicy, ...patch },
        },
        true,
      );
    const create = (fresh: typeof store, invitationId?: string) =>
      fresh.asActor(f.target, null, () =>
        new OrganizationCreateScript({
          ...fresh.services,
          applicationTokenValidation: {
            verifyWorkflowGrant: async () => true,
          } as unknown as typeof fresh.services.applicationTokenValidation,
        }).run({
          instanceId: instance,
          provisionId: v7(),
          invitationId,
          organizationId: v7(),
          name: "invited-" + f.org,
          displayName: "Invited",
        }),
      );
    try {
      const first = await contend(
        pool,
        store.tx,
        () => install(1, { registration: "CLOSED" }),
        () => create(store),
        false,
      );
      expect(first.userErrors[0]?.code).toBe("REGISTRATION_CLOSED");
      const replacement = storage(pool);
      expect((await create(replacement)).userErrors[0]?.code).toBe("REGISTRATION_CLOSED");
      expect((await create(replacement, v7())).userErrors[0]?.code).toBe("REGISTRATION_CLOSED");
      await store.tx.run(() => install(2, { registration: "INVITE_ONLY" }));
      expect((await create(store)).userErrors[0]?.code).toBe("INVITATION_REQUIRED");
      expect((await create(store, v7())).userErrors[0]?.code).toBe("INVALID_INVITATION");
      const invitation = v7();
      await pool.query(
        "INSERT INTO iam.owner_invitation(id,email,handle,display_name,profile_code,initiator) VALUES($1,$2,$3,'Invited','free',$4)",
        [invitation, f.target + "@example.test", "invited-" + f.org, f.owner],
      );
      expect((await create(store, invitation)).organization?.provisioning).toBe(true);
      await store.tx.run(() => install(3, { maintenance: true, banner: "Upgrade" }));
      expect(await admission(replacement.db, { organizationId: f.org })).toBe("suspended");
      expect((await create(store)).userErrors[0]?.code).toBe("TENANT_SUSPENDED");
      expect(
        (await store.tx.run(() => install(2, { registration: "CLOSED" }))).settings.maintenance,
      ).toBe(true);
    } finally {
      await store.tx.run(() => install(4, original.settings));
    }
  }, 20000);
}
