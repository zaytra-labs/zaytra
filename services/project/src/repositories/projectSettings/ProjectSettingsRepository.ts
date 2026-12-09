import { InvalidationScope, projectTags } from "@zaytra/cache";
import { and, asc, eq, isNull } from "drizzle-orm";
import { ReadOnly, Transactional } from "@zaytra/service-runtime";
import { BaseRepository } from "../BaseRepository.js";
import {
  projectAddress,
  projectBrand,
  projectBrandSocialLink,
  projectPhone,
  project,
  type ProjectAddress,
  type ProjectBrand,
  type ProjectBrandSocialLink,
  type ProjectPhone,
} from "../models/index.js";

export interface ProjectSettingsSnapshot {
  address: ProjectAddress | null;
  phones: ProjectPhone[];
  brand: ProjectBrand | null;
  socialLinks: ProjectBrandSocialLink[];
}

export interface ProjectAddressData {
  companyName: string | null;
  countryCode: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  administrativeArea: string | null;
  postalCode: string | null;
}

export interface ProjectContactDetailsData {
  name: string;
  slug: string;
  email: string | null;
  phoneNumbers: string[];
}

export interface ProjectSocialLinkData {
  platform: string;
  url: string;
}

export interface ProjectBrandData {
  defaultLogoMediaId: string | null;
  squareLogoMediaId: string | null;
  coverImageMediaId: string | null;
  primaryColor: string;
  secondaryColor: string;
  slogan: string | null;
  shortDescription: string | null;
  socialLinks: ProjectSocialLinkData[];
}

export interface ProjectDefaultsData {
  timezone: string;
}

export class ProjectSettingsRepository extends BaseRepository {
  async clearFileReferences(fileId: string): Promise<void> {
    if (!InvalidationScope.active()) throw new Error("CACHE_INVALIDATION_OUTSIDE_TRANSACTION");
    // Returned owners are protected by the same touchProject as a regular brand change.
    for (const field of ["defaultLogoMediaId", "squareLogoMediaId", "coverImageMediaId"] as const) {
      const rows = await this.connection
        .update(projectBrand)
        .set({ [field]: null })
        .where(eq(projectBrand[field], fileId))
        .returning({ projectId: projectBrand.projectId });
      for (const row of rows) await this.touchProject(row.projectId);
    }
  }

  @ReadOnly()
  async findByProjectId(projectId: string): Promise<ProjectSettingsSnapshot> {
    const [addresses, phones, brands] = await Promise.all([
      this.connection
        .select()
        .from(projectAddress)
        .where(eq(projectAddress.projectId, projectId))
        .limit(1),
      this.connection
        .select()
        .from(projectPhone)
        .where(eq(projectPhone.projectId, projectId))
        .orderBy(asc(projectPhone.position), asc(projectPhone.id)),
      this.connection
        .select()
        .from(projectBrand)
        .where(eq(projectBrand.projectId, projectId))
        .limit(1),
    ]);

    const brand = brands[0] ?? null;
    const socialLinks = brand
      ? await this.connection
          .select()
          .from(projectBrandSocialLink)
          .where(
            and(
              eq(projectBrandSocialLink.projectId, projectId),
              eq(projectBrandSocialLink.brandId, brand.id),
            ),
          )
          .orderBy(asc(projectBrandSocialLink.position), asc(projectBrandSocialLink.id))
      : [];

    return {
      address: addresses[0] ?? null,
      phones,
      brand,
      socialLinks,
    };
  }

  async replacePhones(projectId: string, phoneNumbers: string[]): Promise<void> {
    await this.touchProject(projectId);
    await this.connection.delete(projectPhone).where(eq(projectPhone.projectId, projectId));

    if (phoneNumbers.length === 0) {
      return;
    }

    const now = new Date().toISOString();
    await this.connection.insert(projectPhone).values(
      phoneNumbers.map((phoneNumber, position) => ({
        projectId,
        phoneNumber,
        position,
        createdAt: now,
        updatedAt: now,
      })),
    );
  }

  async upsertAddress(projectId: string, data: ProjectAddressData): Promise<ProjectAddress> {
    await this.touchProject(projectId);
    const now = new Date().toISOString();
    const [result] = await this.connection
      .insert(projectAddress)
      .values({
        projectId,
        ...data,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: projectAddress.projectId,
        set: { ...data, updatedAt: now },
      })
      .returning();

    return result;
  }

  async upsertBrand(projectId: string, data: ProjectBrandData): Promise<ProjectBrand> {
    await this.touchProject(projectId);
    const { socialLinks, ...brandData } = data;
    const now = new Date().toISOString();
    const [brand] = await this.connection
      .insert(projectBrand)
      .values({
        projectId,
        ...brandData,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: projectBrand.projectId,
        set: { ...brandData, updatedAt: now },
      })
      .returning();

    await this.connection
      .delete(projectBrandSocialLink)
      .where(
        and(
          eq(projectBrandSocialLink.projectId, projectId),
          eq(projectBrandSocialLink.brandId, brand.id),
        ),
      );

    if (socialLinks.length > 0) {
      await this.connection.insert(projectBrandSocialLink).values(
        socialLinks.map((link, position) => ({
          projectId,
          brandId: brand.id,
          platform: link.platform,
          url: link.url,
          position,
          createdAt: now,
          updatedAt: now,
        })),
      );
    }

    return brand;
  }

  @Transactional()
  async restoreContactDetails(projectId: string, data: ProjectContactDetailsData): Promise<void> {
    await this.touchProject(projectId);
    const changed = await this.connection
      .update(project)
      .set({
        name: data.slug,
        displayName: data.name,
        email: data.email,
        updatedAt: new Date(),
      })
      .where(and(eq(project.id, projectId), isNull(project.deletedAt)))
      .returning({ id: project.id });
    if (changed.length) InvalidationScope.touch(projectTags.projectName(data.slug));
    await this.replacePhones(projectId, data.phoneNumbers);
  }

  @Transactional()
  async restoreAddress(projectId: string, data: ProjectAddressData | null): Promise<void> {
    await this.touchProject(projectId);
    if (data) {
      await this.upsertAddress(projectId, data);
      return;
    }
    await this.connection.delete(projectAddress).where(eq(projectAddress.projectId, projectId));
  }

  @Transactional()
  async restoreBrand(projectId: string, data: ProjectBrandData | null): Promise<void> {
    await this.touchProject(projectId);
    if (data) {
      await this.upsertBrand(projectId, data);
      return;
    }
    await this.connection
      .delete(projectBrandSocialLink)
      .where(eq(projectBrandSocialLink.projectId, projectId));
    await this.connection.delete(projectBrand).where(eq(projectBrand.projectId, projectId));
  }

  @Transactional()
  async restoreDefaults(projectId: string, data: ProjectDefaultsData): Promise<void> {
    await this.touchProject(projectId);
    await this.connection
      .update(project)
      .set({ ...data, updatedAt: new Date() })
      .where(and(eq(project.id, projectId), isNull(project.deletedAt)));
  }
}
