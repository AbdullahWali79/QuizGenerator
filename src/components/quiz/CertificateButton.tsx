import { useState } from "react";
import type { ReactElement } from "react";
import { toast } from "sonner";
import { Award } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadCertificates } from "@/lib/certificate";
import type { CertificateInfo } from "@/lib/certificate";
import { fetchQuizLogo } from "@/lib/premium";

export function CertificateButton({
  quizId,
  label,
  filename,
  certificates,
}: {
  quizId: string;
  label: string;
  filename: string;
  certificates: ReadonlyArray<CertificateInfo>;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      disabled={busy || certificates.length === 0}
      onClick={() => {
        setBusy(true);
        void (async (): Promise<void> => {
          try {
            await downloadCertificates(certificates, await fetchQuizLogo(quizId), filename);
          } catch {
            toast.error("Could not create the certificate. Try again.");
          } finally {
            setBusy(false);
          }
        })();
      }}
    >
      <Award className="size-4" /> {busy ? "Preparing..." : label}
    </Button>
  );
}
