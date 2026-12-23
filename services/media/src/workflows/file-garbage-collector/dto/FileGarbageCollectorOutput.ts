export interface FileGarbageCollectorOutput {
  readonly stuckReset: number;
  readonly attempted: number;
  readonly deleted: number;
  readonly skipped: number;
  readonly failed: number;
  readonly batchesProcessed: number;
}
