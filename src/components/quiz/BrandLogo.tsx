import type { ReactElement } from "react";
import { cn } from "@/lib/utils";

export function BrandLogo({ className }: { className?: string }): ReactElement {
  return (
    <img
      src="/cui-logo.png"
      alt="COMSATS University Islamabad logo"
      width={256}
      height={256}
      className={cn("shrink-0 rounded-full object-contain", className)}
    />
  );
}
