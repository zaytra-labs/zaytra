import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Kernel } from "./kernel/Kernel.js";

@Injectable()
export class EventsNestService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EventsNestService.name);
  private kernel!: Kernel;

  constructor(@Inject(Kernel) private readonly initializedKernel: Kernel) {}

  async onModuleInit() {
    this.kernel = this.initializedKernel;

    this.logger.log("Events service started");
  }

  async onModuleDestroy() {
    if (this.kernel) {
      await this.kernel.close();
    }

    this.logger.log("Events service stopped");
  }
}
