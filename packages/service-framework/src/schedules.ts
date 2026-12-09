import "reflect-metadata";
import { CronJob } from "cron";
import { serviceHasRole } from "@zaytra/service-config";
import type { RuntimeClass } from "./definition.js";
import type { ServiceRuntime, Closable } from "./runtime.js";

const SCHEDULE = Symbol.for("zaytra.service-schedule");
export interface ScheduleOptions {
  /** By default the next tick is skipped while the previous one is running. */
  readonly reentrant?: boolean;
}
export interface CronOptions extends ScheduleOptions {
  readonly timeZone?: string;
}
type Schedule = (
  | { kind: "interval"; milliseconds: number }
  | { kind: "cron"; expression: string; timeZone?: string }
) &
  ScheduleOptions;
function decorate(schedule: Schedule): MethodDecorator {
  return (target, method) => {
    Reflect.defineMetadata(SCHEDULE, schedule, target, method);
  };
}
export function Interval(milliseconds: number, options: ScheduleOptions = {}): MethodDecorator {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) {
    throw new Error("Interval must be positive");
  }
  return decorate({ kind: "interval", milliseconds, ...options });
}
export function Cron(expression: string, options: CronOptions = {}): MethodDecorator {
  return decorate({ kind: "cron", expression, ...options });
}

/** Registration in the scheduler only; each tick rechecks the retained executor and shutdown. */
export function startServiceSchedules(
  runtime: ServiceRuntime,
  classes: readonly RuntimeClass[],
  enabled: () => boolean = () => serviceHasRole(runtime.name, "scheduler"),
): Closable {
  const stops: (() => void)[] = [];
  const pending = new Set<Promise<void>>();
  let closed = false;
  const stop = () => {
    closed = true;
    for (const close of stops.splice(0)) {
      close();
    }
  };
  if (runtime.roles.includes("scheduler")) {
    try {
      for (const Class of classes) {
        const instance = runtime.construct(Class);
        const methods = new Set<string>();
        for (
          let proto = Object.getPrototypeOf(instance);
          proto && proto !== Object.prototype;
          proto = Object.getPrototypeOf(proto)
        ) {
          for (const name of Object.getOwnPropertyNames(proto)) {
            methods.add(name);
          }
        }
        for (const name of methods) {
          const schedule = Reflect.getMetadata(SCHEDULE, instance, name) as Schedule | undefined;
          if (!schedule) {
            continue;
          }
          let active = 0;
          const tick = () => {
            if (closed || !enabled() || (active > 0 && !schedule.reentrant)) {
              return;
            }
            active++;
            const work = runtime.contexts
              .run(runtime.createContext("schedule", {}), async () => {
                await (instance as Record<string, () => unknown>)[name]!();
              })
              .catch((error) => runtime.logger.error({ error, schedule: name }, "Schedule failed"))
              .finally(() => {
                active--;
                pending.delete(work);
              });
            pending.add(work);
          };
          if (schedule.kind === "interval") {
            const timer = setInterval(tick, schedule.milliseconds);
            stops.push(() => clearInterval(timer));
          } else {
            const job = new CronJob(schedule.expression, tick, null, false, schedule.timeZone);
            stops.push(() => job.stop());
            job.start();
          }
        }
      }
    } catch (error) {
      stop();
      throw error;
    }
  }
  return {
    close: async () => {
      stop();
      await Promise.allSettled(pending);
    },
  };
}
