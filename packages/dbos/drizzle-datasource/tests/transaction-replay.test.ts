import { DrizzleQueryError, sql } from 'drizzle-orm';
import { DBOS } from '@dbos-inc/dbos-sdk';
import { toTransactionError } from '@dbos-inc/dbos-sdk/datasource';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { DrizzleDataSource } from '../index';

const url = process.env.DBOS_TRANSACTIONAL_STEP_TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;

integration('Drizzle transaction error checkpoints', () => {
  const name = 'drizzle_replay_' + randomUUID().replaceAll('-', '');
  let pool: Pool;
  let run: () => Promise<string>;
  let executions = 0;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    const source = new DrizzleDataSource(name, { connectionString: url });
    run = DBOS.registerWorkflow(
      async () => {
        try {
          await source.runTransaction(async function fail() {
            executions++;
            await source.client.execute(sql.raw("DO $$ BEGIN RAISE EXCEPTION 'sensitive statement' USING ERRCODE='53300'; END $$"));
          });
        } catch (error) {
          const failure = error as { code?: string; cause?: { code?: string } };
          return failure.code ?? failure.cause?.code ?? 'missing SQLSTATE';
        }
        throw new Error('Expected transaction failure');
      },
      { name },
    );
    DBOS.setConfig({ name, systemDatabaseUrl: url!, systemDatabaseSchemaName: name });
    await DBOS.launch();
  }, 30000);

  afterAll(async () => {
    if (DBOS.isInitialized()) await DBOS.shutdown({ deregister: true });
    await pool?.end();
  });

  test('preserves SQLSTATE without SQL or parameters', async () => {
    const id = randomUUID();
    const replay = randomUUID();
    await expect(DBOS.withNextWorkflowID(id, run)).resolves.toBe('53300');
    const { rows } = await pool.query(
      'INSERT INTO dbos.transaction_completion(workflow_id,function_num,error) SELECT $1,function_num,error FROM dbos.transaction_completion WHERE workflow_id=$2 RETURNING error',
      [replay, id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].error).not.toContain('sensitive statement');
    expect(rows[0].error).not.toContain('RAISE EXCEPTION');
    // The step of the SDK stores the live error in the system database.
    const { rows: steps } = await pool.query(`SELECT error FROM "${name}".operation_outputs WHERE workflow_uuid=$1`, [id]);
    expect(steps).toHaveLength(1);
    expect(steps[0].error).toContain('53300');
    expect(steps[0].error).not.toContain('sensitive statement');
    await expect(DBOS.withNextWorkflowID(replay, run)).resolves.toBe('53300');
    expect(executions).toBe(1);
  });

  test('keeps the classification of a lost connection that has no code', () => {
    const failed = (cause: Error) => new DrizzleQueryError('SELECT secret', ['parameter'], cause);
    for (const [message, code] of [
      ['Connection terminated unexpectedly', 'CONNECTION_CLOSED'],
      ['Query read timeout', 'ETIMEDOUT'],
      ['Unknown driver defect', undefined],
    ] as const) {
      const failure = toTransactionError(failed(new Error(message))) as Error & { code?: string };
      expect(failure.message).toBe('Database transaction failed');
      expect(failure.cause).toBeUndefined();
      expect(failure.code).toBe(code);
    }
    const domain = new Error('Name is taken');
    expect(toTransactionError(domain)).toBe(domain);
  });
});
