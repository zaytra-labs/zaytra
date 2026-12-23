import type { OpsOperationsTerm } from "@/graphql/ops-types";
import { sameTerm } from "../../shared/format";

type Term = Pick<OpsOperationsTerm, "key" | "kind" | "unit" | "mode" | "value" | "enabled">;
interface ProfileLike {
  published: number;
  draft: readonly Term[];
  versions: readonly { version: number; terms: readonly Term[] }[];
}

/** Terms of the published version; empty before the first publish. */
export function publishedTerms(profile: ProfileLike) {
  return profile.versions.find((version) => version.version === profile.published)?.terms ?? [];
}

/** Keys whose draft differs from the published version. */
export function draftDifferences(profile: ProfileLike) {
  const published = new Map(publishedTerms(profile).map((term) => [term.key, term]));
  const draft = new Map(profile.draft.map((term) => [term.key, term]));
  return [...new Set([...published.keys(), ...draft.keys()])].filter(
    (key) => !sameTerm(published.get(key), draft.get(key)),
  );
}
