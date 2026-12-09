import { and, eq } from "drizzle-orm";
import { ReadOnly, Transactional } from "@zaytra/service-runtime";
import { BaseRepository } from "../BaseRepository.js";
import { locale, type Locale, type LocaleCode } from "../models/index.js";

export interface CreateLocaleData {
  code: LocaleCode;
  isActive?: boolean;
}

export interface UpdateLocaleData {
  isActive?: boolean;
}

export class LocaleRepository extends BaseRepository {
  @ReadOnly()
  async findByProjectId(projectId: string): Promise<Locale[]> {
    return this.connection.select().from(locale).where(eq(locale.projectId, projectId));
  }

  @Transactional()
  async create(projectId: string, data: CreateLocaleData): Promise<Locale | null> {
    await this.touchProject(projectId);
    const now = new Date();
    const [created] = await this.connection
      .insert(locale)
      .values({
        projectId,
        code: data.code,
        isActive: data.isActive ?? false,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({
        target: [locale.projectId, locale.code],
      })
      .returning();
    return created ?? null;
  }

  @Transactional()
  async setActive(projectId: string, code: LocaleCode, isActive: boolean): Promise<void> {
    await this.touchProject(projectId);
    await this.connection
      .update(locale)
      .set({ isActive, updatedAt: new Date() })
      .where(and(eq(locale.projectId, projectId), eq(locale.code, code)));
  }

  @Transactional()
  async delete(projectId: string, code: LocaleCode): Promise<boolean> {
    await this.touchProject(projectId);
    const deleted = await this.connection
      .delete(locale)
      .where(and(eq(locale.projectId, projectId), eq(locale.code, code)))
      .returning({ code: locale.code });
    return deleted.length > 0;
  }
}
