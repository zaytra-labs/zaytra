/** The UTC day of an instant as a local date, which is what a date picker shows. */
export function utcDay(value?: string | null) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** The instant at a UTC time of day (`HH:MM` or `HH:MM:SS`) on the picked day. */
export function utcInstant(day: Date, time: string) {
  const [hours, minutes, seconds = 0] = time.split(":").map(Number);
  return new Date(
    Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes, seconds),
  ).toISOString();
}
