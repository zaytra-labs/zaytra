import DataLoader from "dataloader";

/** Request-scoped batching for complete connection requests, including scope and page arguments. */
export function createConnectionLoader<Key, Result>(options: {
  batch: (keys: readonly Key[]) => Promise<Array<Result | Error>>;
  cacheKey: (key: Key) => string;
  maxBatchSize?: number;
}): DataLoader<Key, Result, string> {
  return new DataLoader<Key, Result, string>(options.batch, {
    cacheKeyFn: options.cacheKey,
    maxBatchSize: options.maxBatchSize ?? 50,
  });
}
