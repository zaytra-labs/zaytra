"use client";

import { useState } from "react";
import { useIntl } from "react-intl";
import { DatePicker, Input } from "zaytra/admin";
import { utcDay, utcInstant } from "../utc";

const messages = {
  time: { id: "admin.ops.utcTime.time", defaultMessage: "Time, UTC" },
};

/** A UTC day and time of day as one ISO instant; `null` until a day is picked. */
export function UtcDateTimeInput({
  value,
  onChange,
  invalid,
  id,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  invalid?: boolean;
  id?: string;
}) {
  const intl = useIntl();
  const [time, setTime] = useState(() => value?.slice(11, 16) ?? "09:00");
  const day = utcDay(value);
  return (
    <div className="flex gap-2">
      <DatePicker
        id={id}
        className="flex-1"
        value={day}
        invalid={invalid}
        onChange={(next) => onChange(next ? utcInstant(next, time) : null)}
      />
      <Input
        type="time"
        className="w-28"
        aria-label={intl.formatMessage(messages.time)}
        value={time}
        onChange={(event) => {
          // A half-typed time is empty; the last complete one stays.
          if (event.target.value) {
            setTime(event.target.value);
            onChange(day ? utcInstant(day, event.target.value) : null);
          }
        }}
      />
    </div>
  );
}
