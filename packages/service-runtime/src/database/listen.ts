import type { Notification, Pool } from "pg";

export interface PostgresChannelListener {
  unlisten(): Promise<void>;
}

/** LISTEN subscription that restores the connection after a PostgreSQL failure. */
export async function listenToPostgresChannel(
  pool: Pool,
  channel: string,
  onNotification: (payload: string) => void,
  onError: (error: Error) => void = () => {},
): Promise<PostgresChannelListener> {
  if (!/^[a-z_][a-z0-9_]*$/iu.test(channel)) {
    throw new Error(`Invalid PostgreSQL channel name: ${channel}`);
  }
  let closed = false;
  let connecting = false;
  let retryDelay = 100;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let disconnect: (() => void) | undefined;

  function retry() {
    if (closed || connecting || retryTimer) {
      return;
    }
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      void connect().catch((error: unknown) => {
        onError(error instanceof Error ? error : new Error(String(error)));
        retry();
      });
    }, retryDelay);
    retryTimer.unref();
    retryDelay = Math.min(retryDelay * 2, 5_000);
  }

  async function connect() {
    connecting = true;
    let dispose: (() => void) | undefined;
    try {
      const connection = await pool.connect();
      if (closed) {
        connection.release(true);
        return;
      }
      let released = false;
      const receive = (notification: Notification) => {
        if (!closed && notification.channel === channel) {
          onNotification(notification.payload ?? "");
        }
      };
      dispose = () => {
        if (released) {
          return;
        }
        released = true;
        connection.removeListener("notification", receive);
        connection.removeListener("error", failed);
        connection.removeListener("end", ended);
        if (disconnect === dispose) {
          disconnect = undefined;
        }
        // Closing the session also removes the LISTEN; a broken client is not returned to the pool.
        connection.release(true);
      };
      const failed = (error: Error) => {
        const wasReleased = released;
        dispose?.();
        if (!closed && !wasReleased) {
          onError(error);
          retry();
        }
      };
      const ended = () => failed(new Error(`PostgreSQL listener disconnected: ${channel}`));
      disconnect = dispose;
      connection.on("notification", receive);
      connection.on("error", failed);
      connection.on("end", ended);
      await connection.query(`LISTEN "${channel}"`);
      if (closed) {
        dispose();
      } else if (!released) {
        retryDelay = 100;
      }
    } catch (error) {
      dispose?.();
      throw error;
    } finally {
      connecting = false;
      if (!disconnect) {
        retry();
      }
    }
  }

  try {
    await connect();
  } catch (error) {
    closed = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
    }
    throw error;
  }
  return {
    async unlisten() {
      closed = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
      }
      retryTimer = undefined;
      disconnect?.();
    },
  };
}
