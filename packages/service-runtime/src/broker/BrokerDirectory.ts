import type { ServiceBroker } from "./ServiceBroker.js";

export class BrokerDirectory {
  private readonly brokers = new Map<string, ServiceBroker>();

  register(serviceName: string, broker: ServiceBroker): void {
    const existing = this.brokers.get(serviceName);
    if (existing && existing !== broker) {
      throw new Error(`Broker for service "${serviceName}" already registered`);
    }
    this.brokers.set(serviceName, broker);
  }

  deregister(serviceName: string, broker: ServiceBroker): void {
    if (this.brokers.get(serviceName) === broker) {
      this.brokers.delete(serviceName);
    }
  }

  resolve(serviceName: string): ServiceBroker {
    const broker = this.brokers.get(serviceName);
    if (!broker) {
      throw new Error(`Local broker for service "${serviceName}" not found`);
    }
    return broker;
  }

  has(serviceName: string): boolean {
    return this.brokers.has(serviceName);
  }
}
