import type { LimitDeclaration } from "@zaytra/service-config";

export const MiB = 1024 * 1024;
export const defaultFileCeiling = 50 * MiB;
export const mediaLimits = [
  {
    key: "media.storageBytes",
    kind: "GAUGE",
    unit: "bytes",
    scope: "organization",
    min: 0,
    max: Number.MAX_SAFE_INTEGER,
    capabilityStatus: "AVAILABLE",
    checkedAt: "managed upload reservation",
    countedAs: "Managed files including trash and pending reservations",
    modes: ["HARD", "UNLIMITED"],
    default: { kind: "GAUGE", unit: "bytes", mode: "UNLIMITED", value: null },
  },
  {
    key: "media.maxFileBytes",
    kind: "MAX",
    unit: "bytes",
    scope: "project",
    min: 1,
    max: Number.MAX_SAFE_INTEGER,
    capabilityStatus: "AVAILABLE",
    checkedAt: "declared length, stream consumption and final managed object",
    modes: ["HARD"],
    defaultCeiling: defaultFileCeiling,
    default: { kind: "MAX", unit: "bytes", mode: "HARD", value: defaultFileCeiling },
  },
] as const satisfies readonly LimitDeclaration[];
