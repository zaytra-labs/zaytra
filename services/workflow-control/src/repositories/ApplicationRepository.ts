import { and, eq } from "drizzle-orm";
import { BaseRepository } from "./BaseRepository.js";
import { application, type NewApplication } from "./models/index.js";
export type RegisterApplication = Pick<
  NewApplication,
  | "id"
  | "name"
  | "environment"
  | "databaseRef"
  | "systemSchema"
  | "enabled"
  | "executorTimeoutSeconds"
>;

export class ApplicationRepository extends BaseRepository {
  async findByIdentity(
    input: Pick<RegisterApplication, "name" | "environment" | "databaseRef" | "systemSchema">,
  ) {
    return (
      (
        await this.connection
          .select()
          .from(application)
          .where(
            and(
              eq(application.name, input.name),
              eq(application.environment, input.environment),
              eq(application.databaseRef, input.databaseRef),
              eq(application.systemSchema, input.systemSchema ?? "dbos"),
            ),
          )
      )[0] ?? null
    );
  }

  async register(input: RegisterApplication) {
    return this.txManager.run(async () => {
      const [created] = await this.connection
        .insert(application)
        .values({
          id: input.id,
          name: input.name,
          environment: input.environment,
          databaseRef: input.databaseRef,
          systemSchema: input.systemSchema,
          enabled: input.enabled,
          executorTimeoutSeconds: input.executorTimeoutSeconds,
        })
        .onConflictDoNothing({
          target: [
            application.environment,
            application.databaseRef,
            application.systemSchema,
            application.name,
          ],
        })
        .returning();
      return created ?? (await this.findByIdentity(input))!;
    });
  }

  async withLock<T>(id: string, work: () => Promise<T>): Promise<T> {
    return this.txManager.run(async () => {
      await this.lockApplication(id);
      return work();
    });
  }
}
