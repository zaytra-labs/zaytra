import { decode, encode } from "@zaytra/drizzle-query/cursor";
import { z } from "zod";
import { GraphQLError } from "graphql";

export type RosterArgs = {
  first?: number | null;
  last?: number | null;
  after?: string | null;
  before?: string | null;
};
const cursorType = "iam.organizationMember.v1";
export function rosterCursor(organizationId: string, createdAt: string, id: string) {
  return encode({
    type: cursorType,
    filtersHash: organizationId,
    seek: [
      { field: "createdAt", direction: "asc", value: createdAt },
      { field: "id", direction: "asc", value: id },
    ],
  });
}
export function rosterPage(organizationId: string, args: RosterArgs) {
  const size = args.first ?? args.last;
  const backward = args.last != null;
  const invalid = () =>
    new GraphQLError("Invalid membership pagination", { extensions: { code: "BAD_USER_INPUT" } });
  if (
    size == null ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 100 ||
    (backward && (args.first != null || args.after != null)) ||
    (!backward && args.before != null)
  ) {
    throw invalid();
  }
  const cursor = args.after ?? args.before;
  if (cursor == null) {
    return { organizationId, size, backward };
  }
  try {
    const { seek } = decode(cursor);
    const timestamp = z.iso.datetime({ precision: 6 }).parse(seek[0]?.value);
    const id = z.uuid().parse(seek[1]?.value);
    if (rosterCursor(organizationId, timestamp, id) !== cursor) {
      throw invalid();
    }
    return { organizationId, size, backward, bound: { timestamp, id } };
  } catch {
    throw invalid();
  }
}
