import { readFileSync, existsSync } from "node:fs";
const file = process.env.E2E_ADMISSION_CLOCK;
if (!file) throw new Error("Missing admission clock path");
globalThis.zaytraAdmissionClock = () => {
  if (!existsSync(file)) return Date.now();
  const instant = Number(readFileSync(file, "utf8"));
  if (!Number.isSafeInteger(instant) || instant <= 0) throw new Error("Invalid admission instant");
  return instant;
};
