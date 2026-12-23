import { monitorEventLoopDelay } from "node:perf_hooks";
import {
  Counter,
  Gauge,
  Histogram,
  Registry,
  type CounterConfiguration,
  type GaugeConfiguration,
  type HistogramConfiguration,
} from "prom-client";
import { assertMetricContract } from "./contracts.js";

export function createMetricRegistry() {
  const observabilityRegistry = new Registry();

  let defaultsRegistered = false;
  let lag: ReturnType<typeof monitorEventLoopDelay> | undefined;

  function registerRuntimeDefaultMetrics(): void {
    if (defaultsRegistered) {
      return;
    }
    defaultsRegistered = true;
    // prom-client default collectors expose no disposal for their GC/event-loop observers.
    // Own the Node collector lifecycle instead of leaking those observers across restarts.
    const prefix = "zaytra_runtime_";
    let cpu = { user: 0, system: 0 };
    counter({
      name: prefix + "process_cpu_seconds_total",
      help: "Process CPU time in seconds.",
      collect() {
        const next = process.cpuUsage();
        this.inc((next.user + next.system - cpu.user - cpu.system) / 1e6);
        cpu = next;
      },
    });
    gauge({
      name: prefix + "process_start_time_seconds",
      help: "Process start timestamp.",
      collect() {
        this.set(Date.now() / 1000 - process.uptime());
      },
    });
    for (const [key, name] of [
      ["rss", "resident_memory"],
      ["heapUsed", "heap_used"],
      ["heapTotal", "heap_total"],
      ["external", "external_memory"],
    ] as const) {
      gauge({
        name: prefix + name + "_bytes",
        help: "Process memory in bytes.",
        collect() {
          this.set(process.memoryUsage()[key]);
        },
      });
    }
    lag = monitorEventLoopDelay({ resolution: 20 });
    lag.enable();
    gauge({
      name: prefix + "eventloop_lag_seconds",
      help: "Mean event loop delay in seconds.",
      collect() {
        const value = lag?.mean;
        this.set(value && Number.isFinite(value) ? value / 1e9 : 0);
        lag?.reset();
      },
    });
  }

  function existing<T>(name: string): T | undefined {
    return observabilityRegistry.getSingleMetric(name) as T | undefined;
  }

  function counter<T extends string>(
    configuration: Omit<CounterConfiguration<T>, "registers">,
  ): Counter<T> {
    assertMetricContract(configuration.name, configuration.labelNames ?? []);
    return (
      existing<Counter<T>>(configuration.name) ??
      new Counter({ ...configuration, registers: [observabilityRegistry] })
    );
  }

  function gauge<T extends string>(
    configuration: Omit<GaugeConfiguration<T>, "registers">,
  ): Gauge<T> {
    assertMetricContract(configuration.name, configuration.labelNames ?? []);
    return (
      existing<Gauge<T>>(configuration.name) ??
      new Gauge({ ...configuration, registers: [observabilityRegistry] })
    );
  }

  function histogram<T extends string>(
    configuration: Omit<HistogramConfiguration<T>, "registers">,
  ): Histogram<T> {
    assertMetricContract(configuration.name, configuration.labelNames ?? []);
    return (
      existing<Histogram<T>>(configuration.name) ??
      new Histogram({ ...configuration, registers: [observabilityRegistry] })
    );
  }

  return {
    registry: observabilityRegistry,
    counter,
    gauge,
    histogram,
    init: registerRuntimeDefaultMetrics,
    dispose: () => {
      lag?.disable();
      lag = undefined;
      observabilityRegistry.clear();
    },
  };
}
export type MetricRegistry = ReturnType<typeof createMetricRegistry>;
