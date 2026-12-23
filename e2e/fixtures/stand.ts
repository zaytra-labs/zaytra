/** Several stands can run on one machine. Each has its own ports, databases and run directory. */
export const STAND_COUNT = 5;
export const STAND = Number(process.env.E2E_STAND ?? 0);
if (!Number.isInteger(STAND) || STAND < 0 || STAND >= STAND_COUNT) {
  throw new Error("E2E_STAND must be an integer from 0 to 4");
}

export const POSTGRES_PORT = Number(process.env.E2E_POSTGRES_PORT ?? 15432);
export function standSuffix(stand: number): string {
  return stand ? `-${stand}` : "";
}
export const STAND_SUFFIX = standSuffix(STAND);

/** The port of a listener in this stand. PostgreSQL and Redis are shared by all stands. */
export function standPort(port: number): number {
  return port + STAND * 10_000;
}
