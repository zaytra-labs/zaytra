# Schedules

```ts
import { Cron, ServiceSchedule } from "#service";
export class CheckSchedule extends ServiceSchedule {
  @Cron("* * * * *", { timeZone: "UTC" })
  async tick(): Promise<void> {
    await this.broker.startScheduledWorkflow("monitors.checkAll", {
      periodMs: 60_000,
      leaseMs: 50_000,
      input: (run) => ({ run }),
    });
  }
}
```

The started workflow calls `await this.broker.completeScheduledTask(input.run)` as its last step.
Fan out per project with a queued, partitioned workflow; never do long work inside the tick.
