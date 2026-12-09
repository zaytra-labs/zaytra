/** Name resolution is delegated to the canonical reader. */
export class NameResolver {
  resolveOrganizationId(
    name: string,
    loader: (name: string) => Promise<string | null>,
  ): Promise<string | null> {
    return loader(name);
  }
}
