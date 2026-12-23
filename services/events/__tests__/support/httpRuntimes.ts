import type { AddressInfo } from "node:net";
import * as runtime from "@zaytra/service-runtime";
import type { Config } from "@zaytra/service-config";

/** Two processes that know each other only over HTTP: Events and one subscriber. */
export async function startHttpRuntimes(
  subscriber: string,
  register: (subscriber: runtime.ServiceBroker) => void,
) {
  const placement = { core: "events", remote: subscriber };
  const servers: runtime.BrokerHttpServer[] = [];
  const runtimes = Object.fromEntries(
    Object.entries(placement).map(([name, service]) => [
      name,
      {
        services: [service],
        roles: ["api"],
        health_port: 8081,
        provenance: name === "core" ? ["events"] : [],
        broker: { base_url: "http://127.0.0.1:1" },
      },
    ]),
  );
  const start = async (name: keyof typeof placement) => {
    const options = {
      config: {
        services: { events: {}, [subscriber]: {} },
        runtimes,
        global: { environment: "development", log_level: "debug", runtime: name, instance: "test" },
      } as unknown as Config,
      authToken: `${name}-secret`,
      authTokens: { core: "core-secret", remote: "remote-secret" },
      requestTimeoutMs: 5_000,
    };
    const registry = new runtime.ActionRegistry();
    const directory = new runtime.BrokerDirectory();
    const router = new runtime.BrokerRuntimeRouter(
      options,
      new runtime.BrokerHttpClient(options),
      new runtime.BrokerManifestStore(),
    );
    const server = new runtime.BrokerHttpServer(
      { ...options, listenHost: "127.0.0.1", listenPort: 0, shutdownTimeoutMs: 1_000 },
      directory,
      registry,
      null,
    );
    await server.onApplicationBootstrap();
    server.markReady();
    servers.push(server);
    const { port } = server.address() as AddressInfo;
    runtimes[name]!.broker.base_url = `http://127.0.0.1:${port}`;
    const serviceName = placement[name];
    const broker = new runtime.ServiceBroker(registry, { serviceName }, null, router, directory);
    return { broker, router, server, config: options.config };
  };
  const remote = await start("remote");
  register(remote.broker);
  const core = await start("core");
  await core.router.onApplicationBootstrap();
  core.router.onModuleDestroy();
  return {
    remote,
    core,
    async close(): Promise<void> {
      await Promise.all(servers.map((server) => server.onModuleDestroy()));
    },
  };
}
