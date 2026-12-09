import type { Resolvers } from "../generated/types.js";
import { LOCALE_INFO } from "@zaytra/reference-data";

export const typeResolvers: Partial<Resolvers> = {
  // Locale type resolver
  Locale: {
    name: (parent) => {
      const code = parent.code as string as keyof typeof LOCALE_INFO;
      return LOCALE_INFO[code]?.name ?? parent.code;
    },
  },

  // UserError interface resolver
  UserError: {
    __resolveType: () => "GenericUserError",
  },
};
