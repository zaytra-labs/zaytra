import type { Media } from "@zaytra/broker-contracts";
import {
  retryDurableOperation,
  RetryableError,
  type ServiceBroker,
  SideEffectStep,
} from "@zaytra/service-runtime";

type Prepare = Media.LogoAttachmentParams & { operation: "prepare" };
type Release = Media.LogoAttachmentParams & { operation: "release" };

export class LogoAttachments {
  constructor(private readonly broker: Pick<ServiceBroker, "call">) {}

  // Before commit a failed preparation must return control to the command.
  @SideEffectStep({ retry: { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } })
  async prepare(params: Prepare) {
    return this.send(params);
  }

  // A committed outcome requires settlement. Give each attempt a fresh checkpoint.
  release(params: Release) {
    return retryDurableOperation(() => this.releaseOnce(params));
  }

  @SideEffectStep({ retriesAllowed: false })
  private async releaseOnce(params: Release) {
    return this.send(params);
  }

  private async send(params: Prepare | Release) {
    const result = await this.broker.call<Media.LogoAttachmentResult, Media.LogoAttachmentParams>(
      "media.logoAttachment",
      params,
    );
    if (
      result.attachmentId !== params.attachmentId ||
      (params.operation === "release" && result.code !== "RELEASED")
    ) {
      throw new RetryableError("Unconfirmed organization attachment");
    }
    return result;
  }
}
