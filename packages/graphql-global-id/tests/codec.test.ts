import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import {
  composeGlobalId,
  parseGlobalId,
  GlobalIdEntity,
  isGlobalIdType,
  registerGlobalIdTypes,
} from "../src/core.js";
import { encodeGlobalIdByType, decodeGlobalIdByType } from "../src/idCodec.js";
import { GLOBAL_ID_TYPE_CODES } from "../src/typeCodes.js";

const uuid = "550e8400-e29b-41d4-a716-446655440000";

test("SC-gid1: UUID IDs are 24 URL-safe characters for every entity", () => {
  for (const type of Object.values(GlobalIdEntity)) {
    for (const id of [uuid, randomUUID(), "00000000-0000-0000-0000-000000000000"]) {
      const encoded = encodeGlobalIdByType(id, type);
      assert.match(encoded, /^[A-Za-z0-9_-]{24}$/);
      assert.deepEqual(parseGlobalId(encoded), { namespace: "zaytra", typeName: type, id });
      assert.equal(decodeGlobalIdByType(encoded, type), id);
      assert.equal(encodeURIComponent(encoded), encoded);
    }
  }
  assert.equal(
    encodeGlobalIdByType(uuid.toUpperCase(), GlobalIdEntity.File),
    "AAtVDoQA4ptB1KcWRGZVRAAA",
  );
});

test("wire codes remain unique and existing codes cannot be reassigned", () => {
  const entries = Object.entries(GLOBAL_ID_TYPE_CODES).sort((a, b) => a[1] - b[1]);
  assert.equal(new Set(entries.map(([, code]) => code)).size, entries.length);
  assert.equal(GLOBAL_ID_TYPE_CODES.Project, 29);
  assert.equal(GLOBAL_ID_TYPE_CODES.SmtpConnection, 31);
  const retired = Buffer.from(encodeGlobalIdByType(uuid, GlobalIdEntity.Project), "base64url");
  for (const code of [22, 23, 24, 30]) {
    retired.writeUInt16BE(code);
    assert.throws(() => parseGlobalId(retired.toString("base64url")));
  }
  assert.equal(
    createHash("sha256")
      .update(JSON.stringify(entries.filter(([, code]) => code < 1000)))
      .digest("hex"),
    "594faed64de6da6b8fc93eb876f70d7745a1f070a381e8f637764680c71ba332",
  );
});

test("SC-gid2: string and composite keys round-trip without truncation", () => {
  for (const id of [
    "executor/one",
    "ключ 🔑",
    "\uFEFFkey",
    "abcdefghijklmnop",
    Buffer.from(JSON.stringify({ applicationId: "app", workflowId: "order:123" })).toString(
      "base64url",
    ),
  ]) {
    const encoded = encodeGlobalIdByType(id, GlobalIdEntity.File);
    assert.equal(decodeGlobalIdByType(encoded, GlobalIdEntity.File), id);
  }
  assert.throws(() => encodeGlobalIdByType("", GlobalIdEntity.File));
  assert.throws(() => encodeGlobalIdByType("\uD800", GlobalIdEntity.File));
});

test("SC-gid3: wrong types, namespaces and unknown codes are rejected", () => {
  const id = encodeGlobalIdByType(uuid, GlobalIdEntity.File);
  assert.throws(
    () => decodeGlobalIdByType(id, GlobalIdEntity.Project),
    /Unexpected Global ID type/,
  );
  assert.throws(() => composeGlobalId("another", "File", uuid), /namespace/);
  for (const type of ["Unknown", "toString", "__proto__"]) {
    assert.throws(() => composeGlobalId("zaytra", type, uuid), /Unknown Global ID type/);
  }
  assert.throws(() => parseGlobalId(Buffer.alloc(18).toString("base64url")));
  assert.equal(decodeGlobalIdByType(uuid, GlobalIdEntity.File), uuid);
});

test("SC-gid4: malformed and legacy representations are rejected", () => {
  const valid = encodeGlobalIdByType(uuid, GlobalIdEntity.File);
  const malformed = [
    "",
    " ",
    "A",
    valid + "=",
    " " + valid,
    valid + "\n",
    valid.slice(1),
    valid + "AAAA",
    valid.replace(/./, "+"),
    Buffer.from(`gid://zaytra/File/${uuid}`).toString("base64"),
    Buffer.from([0x80, 70, 0xff]).toString("base64url"),
    Buffer.from([0, 70]).toString("base64url"),
    Buffer.concat([Buffer.from([0x80, 70]), Buffer.from(uuid)]).toString("base64url"),
    "gEY", // string header without payload
    "gEZhYh", // non-zero unused trailing bits
  ];
  for (const id of malformed) {
    assert.throws(() => parseGlobalId(id), id);
  }
});

test("registered types round-trip and cannot take platform or duplicate codes", () => {
  registerGlobalIdTypes({ Invoice: 1000 });
  registerGlobalIdTypes({ Invoice: 1000 });
  const encoded = composeGlobalId("zaytra", "Invoice", uuid);
  assert.deepEqual(parseGlobalId(encoded), { namespace: "zaytra", typeName: "Invoice", id: uuid });
  assert.throws(() => registerGlobalIdTypes({ Receipt: 999 }), /reserved for the platform/);
  assert.throws(() => registerGlobalIdTypes({ Receipt: 1000 }), /duplicate Global ID type code/);
  assert.throws(() => registerGlobalIdTypes({ Invoice: 1001 }), /duplicate Global ID type/);
  assert.throws(() => registerGlobalIdTypes({ "bad type": 1002 }), /Invalid/);
});

test("platform and registered types are known, other names are not", () => {
  registerGlobalIdTypes({ Monitor: 1100 });
  assert.equal(isGlobalIdType(GlobalIdEntity.SmtpConnection), true);
  assert.equal(isGlobalIdType("Monitor"), true);
  assert.equal(isGlobalIdType("Incident"), false);
});

test("built-in Apps take platform codes, so the registered range stays free", () => {
  for (const code of Object.values(GLOBAL_ID_TYPE_CODES)) {
    assert.ok(code < 1000);
  }
});
