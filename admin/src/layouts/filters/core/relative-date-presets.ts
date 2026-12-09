export const relativeDatePresets = {
  "relative:1h": { hours: 1, label: "admin.core.filters.datePresets.oneHourAgo" },
  "relative:24h": { hours: 24, label: "admin.core.filters.datePresets.twentyFourHoursAgo" },
  "relative:7d": { hours: 168, label: "admin.core.filters.datePresets.sevenDaysAgo" },
  "relative:14d": { hours: 336, label: "admin.core.filters.datePresets.fourteenDaysAgo" },
  "relative:30d": { hours: 720, label: "admin.core.filters.datePresets.thirtyDaysAgo" },
} as const;

export type RelativeDatePreset = keyof typeof relativeDatePresets;

export function isRelativeDatePreset(value: unknown): value is RelativeDatePreset {
  return typeof value === "string" && Object.hasOwn(relativeDatePresets, value);
}
