import { useState } from "react";
import type { ReactElement } from "react";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function QuestionImage({ source, alt }: { source: string; alt: string }): ReactElement {
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  return (
    <div className="my-3 flex min-h-24 items-center justify-center overflow-hidden rounded-md border border-border bg-muted p-2">
      {failed ? (
        <div className="space-y-2 p-3 text-center">
          <p className="text-sm text-destructive">Question image could not be loaded.</p>
          <Button size="sm" variant="outline" onClick={() => { setFailed(false); setRetry(retry + 1); }}>
            <RotateCw className="size-4" /> Retry image
          </Button>
        </div>
      ) : (
        <img key={retry} src={source} alt={alt} className="max-h-80 max-w-full object-contain" referrerPolicy="no-referrer" onError={() => { setFailed(true); }} />
      )}
    </div>
  );
}