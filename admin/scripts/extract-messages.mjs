import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { adminRoot, resolveLocalePackages } from "../config/localization/packages.mjs";
import { collectMessages } from "../config/localization/source-messages.mjs";
import { scopePath } from "../config/localization/scopes.mjs";

const catalogs = resolveLocalePackages().get("en").catalogs;
for (const [id, { scope, defaultMessage, file }] of collectMessages(resolve(adminRoot, "src"))) {
  if (!catalogs.has(scope)) {
    throw new Error(`Declare scope ${scope} in the English manifest first`);
  }
  const messages = catalogs.get(scope).messages;
  if (defaultMessage !== undefined) {
    messages[id] = defaultMessage;
  }
  if (messages[id] === undefined) {
    throw new Error(`Missing defaultMessage or English translation: ${id} (${file})`);
  }
}
for (const [scope, { messages }] of catalogs) {
  const path = resolve(adminRoot, `../packages/admin-locales/en/messages/${scopePath(scope)}.json`);
  mkdirSync(resolve(path, ".."), { recursive: true });
  writeFileSync(
    path,
    JSON.stringify(Object.fromEntries(Object.entries(messages).sort()), null, 2) + "\n",
  );
}
