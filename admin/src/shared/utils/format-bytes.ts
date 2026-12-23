const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const;

/** Size in the largest unit that keeps it above one, formatted by the number formatter of the page. */
export function formatBytes(bytes: number, formatNumber: (value: number) => string): string {
  let unit = 0;
  let amount = bytes;
  while (Math.abs(amount) >= 1024 && unit < UNITS.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  return `${formatNumber(amount)} ${UNITS[unit]}`;
}
