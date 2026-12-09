// Secret values never become part of a Docker service specification.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const bindings = JSON.parse(fs.readFileSync("/opt/zaytra/bindings.json", "utf8"));
const service = process.env.ZAYTRA_DEPLOY_SERVICE;
// The secret value is the file contents without one trailing newline: secret stores and
// editors add it on export, while multi-line keys must be preserved verbatim.
const readSecret = (key) => fs.readFileSync(`/run/secrets/${key}`, "utf8").replace(/\r?\n$/, "");
for (const [key, consumers] of Object.entries(bindings)) {
  if (consumers.includes(service)) process.env[key] = readSecret(key);
}
if (process.env.ZAYTRA_SENTRY_DSN_SECRET) {
  const key = process.env.ZAYTRA_SENTRY_DSN_SECRET;
  if (!bindings[key]?.includes(service)) throw new Error("No Sentry DSN binding for the process");
  process.env.SENTRY_DSN = process.env[key];
}
let gatewaySchema;
if (service?.startsWith("gateway-")) {
  // Rebind the already composed schema to this deployment's service DNS.
  // This performs no schema composition or application build.
  const requireApp = require("node:module").createRequire("/app/package.json");
  const { parse, print, visit, Kind } = requireApp("graphql");
  const surface = service.slice("gateway-".length);
  // The image's supergraph is built by `zaytra schema build --config` into `.zaytra/build/`.
  const schemaArgument = `.zaytra/build/supergraph-${surface}.graphql`;
  const schemaPath = `/app/${schemaArgument}`;
  const endpoints = JSON.parse(fs.readFileSync("/opt/zaytra/endpoints.json", "utf8"));
  let count = 0;
  const document = visit(parse(fs.readFileSync(schemaPath, "utf8")), {
    Directive(node) {
      if (node.name.value !== "join__graph") return;
      const name = node.arguments.find((a) => a.name.value === "name")?.value.value;
      if (!endpoints[name]) throw new Error(`No endpoint for subgraph ${name}`);
      count++;
      return {
        ...node,
        arguments: node.arguments.map((a) =>
          a.name.value === "url"
            ? { ...a, value: { kind: Kind.STRING, value: endpoints[name] } }
            : a,
        ),
      };
    },
  });
  if (!count) throw new Error("The image has no compatible federation schema");
  // The image is owned by root, while gateways run as the unprivileged node user.
  const schemaDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "zaytra-supergraph-"));
  const renderedPath = path.join(schemaDirectory, `supergraph-${surface}.graphql`);
  fs.writeFileSync(renderedPath, print(document), { mode: 0o600 });
  gatewaySchema = { schemaArgument, renderedPath };
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && !a.internal && a.family === "IPv4");
  const internal = addresses.find((a) => a.address.startsWith("10.80."));
  if (!internal) throw new Error("Internal overlay address for the gateway callback not found");
  process.env.ZAYTRA_GATEWAY_CALLBACK_HOST = internal.address;
}
const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error("Process command is not set");
if (gatewaySchema) {
  const index = args.indexOf(gatewaySchema.schemaArgument);
  if (index < 0) throw new Error("Gateway command does not contain the supergraph path");
  args[index] = gatewaySchema.renderedPath;
}
// Stack traces of bundled services point at TypeScript sources instead of dist bundles.
if (!/(^|\s)--enable-source-maps(\s|$)/.test(process.env.NODE_OPTIONS ?? ""))
  process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} --enable-source-maps`.trim();
const child = spawn(command, args, { stdio: "inherit", env: process.env });
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => child.kill(signal));
child.on("error", () => process.exit(1));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
