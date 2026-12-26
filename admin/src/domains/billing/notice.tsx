import type { ReactNode } from "react";
import { LuInfo, LuTriangleAlert } from "react-icons/lu";
import { Alert, AlertAction, AlertTitle } from "zaytra/admin";

export function Notice({
  variant,
  action,
  children,
}: {
  variant: "info" | "warning";
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Alert variant={variant} role={variant === "warning" ? "alert" : "status"}>
      {variant === "warning" ? <LuTriangleAlert /> : <LuInfo />}
      <AlertTitle>{children}</AlertTitle>
      {action && <AlertAction>{action}</AlertAction>}
    </Alert>
  );
}
