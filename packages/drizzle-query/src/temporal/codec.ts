/** UTC instant with a four-digit year and six fractional digits. */
export type DateTimeString = string & { readonly __dateTimeString: "UTC-microseconds" };

const calendar = /^(\d{4})-(\d{2})-(\d{2})$/;
const iso =
  /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d{1,6}))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const postgres =
  /^(\d{4}-\d\d-\d\d)[ T]([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d{1,6}))?(Z|[+-](?:[01]\d|2[0-3])(?::[0-5]\d(?::[0-5]\d)?)?)$/;
const civil = /^(\d{4}-\d\d-\d\d)T((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\.(\d{1,6}))?$/;
const monthDays = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function days(year: number, month: number): number {
  return month === 2 && year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
    ? 29
    : monthDays[month]!;
}
function invalid(): never {
  throw new RangeError("Invalid date, time or UTC offset");
}
function two(n: number) {
  return String(n).padStart(2, "0");
}

export function calendarDate(value: unknown): string {
  const match = typeof value === "string" && calendar.exec(value);
  if (!match) {
    invalid();
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days(year, month)) {
    invalid();
  }
  return match[0];
}

/** No timezone is implied by a civil timestamp. */
export function localDateTime(value: unknown): string {
  const match = typeof value === "string" && civil.exec(value);
  if (!match) {
    invalid();
  }
  return calendarDate(match[1]) + "T" + match[2] + "." + (match[3] ?? "").padEnd(6, "0");
}

export function pgLocalDateTime(value: unknown): string {
  return localDateTime(typeof value === "string" ? value.replace(" ", "T") : value);
}

// Offsets can move a value across at most one midnight. Keep the fractional
// field as digits, including historical PostgreSQL offsets with seconds.
function adjacent(date: string, delta: -1 | 1) {
  let year = Number(date.slice(0, 4)),
    month = Number(date.slice(5, 7)),
    day = Number(date.slice(8)) + delta;
  if (day === 0) {
    if (--month === 0) {
      year--;
      month = 12;
    }
    day = days(year, month);
  } else if (day > days(year, month)) {
    day = 1;
    if (++month === 13) {
      year++;
      month = 1;
    }
  }
  if (year < 1 || year > 9999) {
    invalid();
  }
  return String(year).padStart(4, "0") + "-" + two(month) + "-" + two(day);
}

function normalize(value: unknown, grammar: RegExp): DateTimeString {
  if (typeof value !== "string") {
    invalid();
  }
  const match = grammar.exec(value);
  if (!match) {
    invalid();
  }
  let date = calendarDate(match[1]);
  const zone = match[6]!;
  let time = value.slice(11, 19);
  if (zone !== "Z" && zone !== "+00" && zone !== "+00:00") {
    const offset =
      Number(zone.slice(1, 3)) * 3600 + Number(zone.slice(4, 6)) * 60 + Number(zone.slice(7, 9));
    let seconds =
      Number(match[2]) * 3600 +
      Number(match[3]) * 60 +
      Number(match[4]) +
      (zone[0] === "+" ? -offset : offset);
    if (seconds < 0) {
      date = adjacent(date, -1);
      seconds += 86400;
    }
    if (seconds >= 86400) {
      date = adjacent(date, 1);
      seconds -= 86400;
    }
    time =
      two(Math.floor(seconds / 3600)) +
      ":" +
      two(Math.floor(seconds / 60) % 60) +
      ":" +
      two(seconds % 60);
  }
  return (date + "T" + time + "." + (match[5] ?? "").padEnd(6, "0") + "Z") as DateTimeString;
}

/** Parse an ISO instant supplied by an API caller. */
export function instant(value: unknown): DateTimeString {
  return normalize(value, iso);
}

/** Decode the ISO DateStyle emitted by PostgreSQL, including in non-UTC sessions. */
export function pgInstant(value: unknown): DateTimeString {
  return normalize(value, postgres);
}

/** Use only when the source explicitly owns a millisecond clock. */
export function fromEpochMilliseconds(value: number): DateTimeString {
  if (!Number.isSafeInteger(value)) {
    invalid();
  }
  return instant(new Date(value).toISOString());
}

/** Integer days since 0001-01-01. The four-digit year keeps all day counts exact. */
function firstDay(year: number) {
  const n = year - 1;
  return n * 365 + Math.floor(n / 4) - Math.floor(n / 100) + Math.floor(n / 400);
}

export function epochMicroseconds(value: string): bigint {
  const s = instant(value);
  const year = Number(s.slice(0, 4));
  let day = firstDay(year) - firstDay(1970) + Number(s.slice(8, 10)) - 1;
  for (let month = Number(s.slice(5, 7)) - 1; month > 0; month--) {
    day += days(year, month);
  }
  const seconds =
    day * 86400 +
    Number(s.slice(11, 13)) * 3600 +
    Number(s.slice(14, 16)) * 60 +
    Number(s.slice(17, 19));
  return BigInt(seconds) * 1_000_000n + BigInt(s.slice(20, 26));
}

/** Inverse of epochMicroseconds. All calendar calculations use whole UTC days. */
export function fromEpochMicroseconds(value: bigint): DateTimeString {
  const dayLength = 86_400_000_000n;
  const fraction = ((value % dayLength) + dayLength) % dayLength;
  const day = Number((value - fraction) / dayLength) + firstDay(1970);
  if (day < 0 || day >= firstDay(10000)) {
    invalid();
  }
  let year = 1,
    high = 10000;
  while (high - year > 1) {
    const mid = Math.floor((year + high) / 2);
    if (firstDay(mid) <= day) {
      year = mid;
    } else {
      high = mid;
    }
  }
  let remaining = day - firstDay(year),
    month = 1;
  while (remaining >= days(year, month)) {
    remaining -= days(year, month++);
  }
  const seconds = Number(fraction / 1_000_000n);
  return instant(
    String(year).padStart(4, "0") +
      "-" +
      two(month) +
      "-" +
      two(remaining + 1) +
      "T" +
      two(Math.floor(seconds / 3600)) +
      ":" +
      two(Math.floor(seconds / 60) % 60) +
      ":" +
      two(seconds % 60) +
      "." +
      String(fraction % 1_000_000n).padStart(6, "0") +
      "Z",
  );
}

export function addMilliseconds(value: string, delta: number): DateTimeString {
  if (!Number.isSafeInteger(delta)) {
    invalid();
  }
  return fromEpochMicroseconds(epochMicroseconds(value) + BigInt(delta) * 1000n);
}
