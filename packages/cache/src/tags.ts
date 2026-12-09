export function defineCacheTags<const N extends string>(service: string, names: readonly N[]) {
  return Object.fromEntries(
    names.map((name) => [name, (id: string) => `${service}:${name}:${encodeURIComponent(id)}`]),
  ) as Record<N, (id: string) => string>;
}
export const iamTags = defineCacheTags("iam", ["session", "user", "org"]);
export const projectTags = defineCacheTags("project", ["project", "projectName"]);
export const appsTags = defineCacheTags("apps", ["installation", "projectApp"]);
