import type { ReactElement } from "react";
import { cn } from "@/lib/utils";

// WeConnect Innovative Solutions mark (icon only). The sign-in page shows the
// full logo with the name, /weconnect-logo-full.png.
export function BrandLogo({ className }: { className?: string }): ReactElement {
  return (
    <img
      src="/weconnect-logo.png"
      alt="WeConnect Innovative Solutions logo"
      width={512}
      height={512}
      className={cn("shrink-0 object-contain", className)}
    />
  );
}
