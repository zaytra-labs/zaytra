import { getRealm } from "@/auth";

function handle(request: Request) {
  return getRealm().handler(request);
}

export { handle as GET, handle as POST };
