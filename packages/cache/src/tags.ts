export function defineCacheTags<const N extends string>(service: string, names: readonly N[]) {
  return Object.fromEntries(
    names.map((name) => [name, (id: string) => `${service}:${name}:${encodeURIComponent(id)}`]),
  ) as Record<N, (id: string) => string>;
}
export const iamTags = defineCacheTags("iam", [
  "realm",
  "client",
  "grant",
  "consent",
  "session",
  "user",
  "org",
  "project",
  "projectName",
  "organizationProjects",
  "instance",
]);
export const appsTags = defineCacheTags("apps", ["installation", "projectApp"]);
