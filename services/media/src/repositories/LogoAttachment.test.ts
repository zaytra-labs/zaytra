import { readFileSync } from "node:fs";
import { expect, test } from "@jest/globals";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { AssetGroupRepository } from "./AssetGroupRepository.js";
import { FileBackRefRepository } from "./FileBackRefRepository.js";

test("SC-ou44 a delayed release never removes the next use of the same logo", async () => {
  const pg = new PGlite();
  try {
    const organizationId = "00000000-0000-4000-8000-000000000001";
    const fileId = "00000000-0000-4000-8000-000000000002";
    await pg.exec(`CREATE SCHEMA media;
 CREATE TABLE media.files(id uuid PRIMARY KEY,asset_group_id uuid,deleted_at timestamptz,access text DEFAULT 'PUBLIC');
 CREATE TABLE media.asset_groups(id uuid PRIMARY KEY,owner_id text,owner_type text,organization_id uuid,closing boolean DEFAULT false,created_at timestamptz DEFAULT now());
 INSERT INTO media.asset_groups(id,owner_id,owner_type) VALUES ('${organizationId}','${organizationId}','organization');
 INSERT INTO media.files VALUES ('${fileId}','${organizationId}',NULL);`);
    for (const file of ["0205_files__file_back_refs", "0207_files__logo_attachment"]) {
      await pg.exec(
        readFileSync(
          new URL("../../migrations/domains/0200_files/" + file + ".sql", import.meta.url),
          "utf8",
        ),
      );
    }
    const db = drizzle(pg);
    const repo = new FileBackRefRepository(db as never, { getConnection: () => db } as never);
    const prepare = (attachmentId: string) =>
      repo.logoAttachment({ operation: "prepare", fileId, organizationId, attachmentId });
    const release = (attachmentId: string) =>
      repo.logoAttachment({
        operation: "release",
        fileId,
        organizationId,
        attachmentId,
        fenceIfAbsent: false,
        effectId: "release:" + attachmentId,
      });
    const assets = new AssetGroupRepository(
      db as never,
      {
        getConnection: () => db,
        isInTransaction: () => true,
        run: (fn: () => Promise<unknown>) => fn(),
      } as never,
    );
    expect(await assets.closeProvision("organization", organizationId, "unknown-owner")).toBeNull();
    expect(await assets.findByOwner("organization", organizationId)).toBeTruthy();
    await assets.closeProvision("project", "pending", "late-command");
    await expect(assets.provision("project", "pending", "late-command")).rejects.toThrow(
      "CONFLICT",
    );
    const pending = { ownerType: "project" as const, ownerId: "pending" };
    await expect(assets.getOrCreate(pending)).rejects.toThrow("MEDIA_OWNER_CLOSED");
    await expect(assets.create(pending)).rejects.toThrow("MEDIA_OWNER_CLOSED");
    expect(await assets.findByOwner("project", "pending")).toBeNull();
    await expect(release("unknown")).rejects.toThrow("Unknown logo attachment");
    await repo.logoAttachment({
      operation: "release",
      fenceIfAbsent: true,
      fileId,
      organizationId,
      attachmentId: "opaque-attachment",
      effectId: "opaque-effect",
    });
    expect((await prepare("opaque-attachment")).code).toBe("RELEASED");
    expect((await prepare("first")).code).toBe("LINKED");
    await prepare("first");
    await prepare("second");
    await release("first");
    await release("first");
    expect((await prepare("first")).code).toBe("RELEASED");
    expect(await repo.countByFileId(fileId)).toBe(1);
    await expect(
      repo.unlink({
        fileId,
        role: "logo",
        entityType: "organization",
        service: "iam",
        entityId: organizationId,
      }),
    ).rejects.toThrow("managed");
    await release("second");
    expect(await repo.countByFileId(fileId)).toBe(0);
    await repo.closeLogoOwner(organizationId);
    expect((await prepare("late")).code).toBe("FILE_INACTIVE");
  } finally {
    await pg.close();
  }
}, 30000);
