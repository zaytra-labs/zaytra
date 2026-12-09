/**
 * A wave of cacheable reads: misses of all groups of the wave are loaded in one tick, so their SQL
 * can be sent as a single statement (`createJsonSectionBatch` of the `@zaytra/drizzle-query`
 * package).
 *
 * A group read joins the wave before accessing the cache and leaves it as soon as it stops waiting
 * for the cache: it got a value, bypassed the cache, or started (or is waiting for another) load. A
 * group's miss batch does not go into its own `setImmediate`, but waits until no reads still
 * looking at the cache remain in the wave. Then the loads of all groups are started one after
 * another in a single tick. Each group remains a separate cacheable read: its own key, its own
 * tags, its own batch dependency scope.
 *
 * A wave is created per request and shared by the loaders of one read stage. Reads of the next wave
 * (nested resolvers) start after the results of the previous one and are sent separately.
 */
export class ReadWave {
  /** Reads still waiting for the cache. */
  private waiting = 0;
  private readonly ready: Array<() => void> = [];
  private scheduled = false;

  /**
   * A wave read. `leave` is passed to `Cache.get` as the "no longer waiting for the cache" signal;
   * after the read finishes it is called in any case, so an error does not hold up the wave.
   */
  track<T>(read: (leave: () => void) => Promise<T>): Promise<T> {
    this.waiting++;
    let left = false;
    const leave = () => {
      if (left) {
        return;
      }
      left = true;
      this.waiting--;
      this.schedule();
    };
    let pending: Promise<T>;
    try {
      pending = read(leave);
    } catch (error) {
      leave();
      throw error;
    }
    return pending.finally(leave);
  }

  /** A group's miss batch: started together with the batches of the other groups of the wave. */
  submit(load: () => void) {
    this.ready.push(load);
    this.schedule();
  }

  private schedule() {
    if (this.scheduled || this.waiting > 0 || this.ready.length === 0) {
      return;
    }
    this.scheduled = true;
    setImmediate(() => {
      this.scheduled = false;
      if (this.waiting > 0) {
        return;
      }
      for (const load of this.ready.splice(0)) {
        load();
      }
    });
  }
}
