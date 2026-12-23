import DataLoader from "dataloader";
import { domainOf, scopeOf } from "../authorization/accessScope.js";
import { selectorKey } from "../authorization/authorizationSnapshot.js";
import type { Repository } from "../repositories/Repository.js";
import type { RoleView, RoleViewKey } from "../repositories/organization/roleViews.js";

export interface DomainKey {
  organizationId: string;
  domain: string;
}
export interface RoleKey extends DomainKey {
  name: string;
  roleId?: string;
}

function viewKey(key: RoleViewKey) {
  return key.kind === "domain"
    ? JSON.stringify(["domain", key.scope.organizationId, domainOf(key.scope)])
    : key.kind + selectorKey(key);
}

/** A single request-local queue for role selectors and domain lists. */
export class RoleLoader {
  private readonly views: DataLoader<RoleViewKey, RoleView[], string>;

  constructor(
    repository: Repository,
    private readonly organizationId?: string | null,
  ) {
    this.views = new DataLoader<RoleViewKey, RoleView[], string>(
      async (keys) => {
        const byKey = new Map<string, RoleView[]>();
        const roles = await repository.role.readRoleViews(keys);
        for (const role of roles) {
          const scope = scopeOf(role.organizationId, role.domain);
          byKey.set(viewKey({ kind: "id", organizationId: role.organizationId, roleId: role.id }), [
            role,
          ]);
          byKey.set(viewKey({ kind: "name", scope, name: role.name }), [role]);
          const domain = viewKey({ kind: "domain", scope });
          const list = byKey.get(domain) ?? [];
          list.push(role);
          byKey.set(domain, list);
        }
        return keys.map((key) => byKey.get(viewKey(key)) ?? []);
      },
      { cacheKeyFn: viewKey },
    );
  }

  readonly role = {
    load: async ({ organizationId, domain, name, roleId }: RoleKey): Promise<RoleView | null> => {
      if (organizationId !== this.organizationId) {
        return null;
      }
      const [row] = await this.views.load(
        roleId !== undefined
          ? { kind: "id", organizationId, roleId }
          : { kind: "name", scope: scopeOf(organizationId, domain), name },
      );
      return row?.domain === domain && row.name === name ? row : null;
    },
    clearAll: () => {
      this.views.clearAll();
    },
  };

  readonly rolesByDomain = {
    load: async ({ organizationId, domain }: DomainKey): Promise<RoleView[]> =>
      organizationId === this.organizationId
        ? this.views.load({ kind: "domain", scope: scopeOf(organizationId, domain) })
        : [],
    clearAll: () => {
      this.views.clearAll();
    },
  };
}
