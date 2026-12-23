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
Start each queued child through a dedicated `@ChildWorkflowStep()` directly from the parent body.
Use stable parent, step and call identities per project and period. Never do long work in the tick.
