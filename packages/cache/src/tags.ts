export function defineCacheTags<const N extends string>(service: string, names: readonly N[]) {
  return Object.fromEntries(
    names.map((name) => [name, (id: string) => `${service}:${name}:${encodeURIComponent(id)}`]),
  ) as Record<N, (id: string) => string>;
}
