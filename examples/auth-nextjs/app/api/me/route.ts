import { getRealm } from "@/auth";

/** An API route of the application: the browser sends `Authorization: Bearer <getToken()>`. */
export async function GET(request: Request) {
  const session = await getRealm().getAuth(request);
  if (!session) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  return Response.json({ userId: session.userId });
}
