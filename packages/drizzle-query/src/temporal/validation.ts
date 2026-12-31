import { z } from "zod";
import { instant, localDateTime, calendarDate } from "./codec.js";

/** Only normalize fields whose schema explicitly declares the temporal type. */
function temporalSchema(normalize: (value: string) => string) {
  return z.string().transform((value, ctx) => {
    try {
      return normalize(value);
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid date or time" });
      return z.NEVER;
    }
  });
}

export const instantSchema = temporalSchema(instant);
export const localDateTimeSchema = temporalSchema(localDateTime);
export const calendarDateSchema = temporalSchema(calendarDate);
