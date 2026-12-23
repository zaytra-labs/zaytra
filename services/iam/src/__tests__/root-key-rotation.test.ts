import { randomBytes } from "node:crypto";
import { expect, it } from "@jest/globals";
import { rotateRootKeys } from "../operator.js";

const key = () => randomBytes(32).toString("base64");
const rotate = (active: string, versions: number[], from = 1, to = 2) =>
  // The address is never used: every refusal comes before the first connection.
  rotateRootKeys(
    "postgresql://unused.invalid/iam",
    { from, to, endApplicationSessions: false },
    {
      IAM_APPLICATION_AUTH_ROOT_KEYS: JSON.stringify(
        Object.fromEntries(versions.map((version) => [version, key()])),
      ),
      IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION: active,
    },
  );

it("SC-rs7e refuses a rotation that the deployment is not ready for", async () => {
  await expect(rotate("1", [1, 2])).rejects.toThrow(/must already name the target version/);
  await expect(rotate("2", [1, 2], 2, 2)).rejects.toThrow(/must already name the target version/);
  await expect(rotate("2", [2])).rejects.toThrow();
});
