import { Tag } from "antd";

export function StatusTag({ value }: { value?: string | null }) {
  const color =
    value === "ERROR" || value === "DEAD" || value === "MAX_RECOVERY_ATTEMPTS_EXCEEDED"
      ? "error"
      : value === "SUCCESS" || value === "CONNECTED"
        ? "success"
        : value === "PENDING"
          ? "processing"
          : value === "ENQUEUED" || value === "DISCONNECTED" || value === "DELAYED"
            ? "warning"
            : "default";
  return (
    <Tag variant="outlined" color={color}>
      {value ?? "—"}
    </Tag>
  );
}
