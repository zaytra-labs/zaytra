import pg from "pg";
export async function query(database: string, sql: string, params: unknown[] = []) {
  const client = new pg.Client({
    host: "127.0.0.1",
    port: 15432,
    user: "postgres",
    password: "postgres",
    database,
  });
  await client.connect();
  try {
    return (await client.query(sql, params)).rows;
  } finally {
    await client.end();
  }
}
