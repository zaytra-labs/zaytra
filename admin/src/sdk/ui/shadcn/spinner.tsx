import type { ComponentProps } from "react";
import { LuLoaderCircle } from "react-icons/lu";

import { cn } from "./utils";

function Spinner({ className, ...props }: ComponentProps<"svg">) {
  return (
    <LuLoaderCircle
      role="status"
      aria-label="Loading"
      data-slot="spinner"
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  );
}

export { Spinner };
