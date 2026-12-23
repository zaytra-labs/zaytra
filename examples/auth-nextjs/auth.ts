import { createZaytraAuth, type ZaytraAuth } from "@zaytra/auth/nextjs";

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in the server environment. See .env.example.`);
  return value;
}

let instance: ZaytraAuth | undefined;

/** Read server credentials on the first request so builds need no realm secrets. */
export function getRealm() {
  return (instance ??= createZaytraAuth({
    issuer: required("ZAYTRA_AUTH_ISSUER"),
    internalUrl: process.env.ZAYTRA_AUTH_INTERNAL_URL || undefined,
    clientId: required("ZAYTRA_AUTH_CLIENT_ID"),
    clientSecret: required("ZAYTRA_AUTH_CLIENT_SECRET"),
    origin: required("APP_ORIGIN"),
    // Newest first. Keep older secrets for the session lifetime after a rotation.
    secret: required("ZAYTRA_AUTH_COOKIE_SECRET")
      .split(",")
      .map((secret) => secret.trim()),
  }));
}
