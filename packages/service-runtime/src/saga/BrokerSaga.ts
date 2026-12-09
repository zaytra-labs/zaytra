/**
 * @file BrokerSaga compatibility class
 * @description Workflow base class exported under the legacy broker saga name
 */

import { BaseSaga } from "@zaytra/workflow-runtime";
import type { ServiceBroker } from "../broker/ServiceBroker.js";

/**
 * Workflow base class with broker integration under the Saga compatibility API.
 *
 * Extends BaseSaga from @zaytra/workflow-runtime and adds:
 * - Access to ServiceBroker for inter-service calls
 * - Automatic service name resolution from broker
 *
 * @example
 * class TicketSaga extends BrokerSaga<TicketInput, TicketOutput> {
 *   constructor(broker: ServiceBroker) {
 *     super(broker);
 *   }
 *
 *   @Saga("createTicket")
 *   async run(input: TicketInput): Promise<TicketOutput> {
 *     const assignment = await this.reserveAssignee(input);
 *     const ticket = await this.openTicket(input, assignment);
 *     return { ticketId: ticket.ticketId };
 *   }
 *
 *   @SagaStep()
 *   private async reserveAssignee(input: TicketInput) { ... }
 *
 *   private async compensateReserveAssignee(input: TicketInput) { ... }
 * }
 */
export abstract class BrokerSaga<TInput, TOutput> extends BaseSaga<TInput, TOutput> {
  constructor(public readonly broker: ServiceBroker) {
    super(broker.getWorkflowRegistry(), broker["options"].serviceName);
  }
}
