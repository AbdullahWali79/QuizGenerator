import { useQuery } from "@tanstack/react-query";
import type { UseQueryResult } from "@tanstack/react-query";
import { z } from "zod";
import { getNeon } from "@/integrations/neon/client";
import type { Json } from "@/integrations/neon/types";

export type PlanId = "basic" | "pro";

export interface Plan {
  id: PlanId;
  name: string;
  price: number;
  features: ReadonlyArray<string>;
}

// Prices must match public.plan_price() in docs/sql/0021_admin_packages.sql.
export const PLANS: ReadonlyArray<Plan> = [
  {
    id: "basic",
    name: "Basic",
    price: 1000,
    features: [
      "Unlimited quizzes for one month",
      "MCQ and justification quizzes from Excel",
      "Shared timer, focus mode and retake approval",
      "Results, answer key and review PDFs, Excel/CSV export",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    price: 2000,
    features: [
      "Everything in Basic",
      "Your own logo on your admin page",
      "Your own logo on the quiz page your students see",
      "Your own watermark on the quiz page and on all quiz PDFs",
      "Priority support from We Connect Innovative Solutions",
    ],
  },
];

export function planName(id: string): string {
  return PLANS.find((p) => p.id === id)?.name ?? id;
}

export function formatRupees(amount: number): string {
  return `Rs ${amount.toLocaleString("en-PK")}`;
}

export interface BankDetails {
  bankName: string;
  accountTitle: string;
  accountNumber: string;
  note: string;
}

export interface PendingPayment {
  plan: string;
  amount: number;
  transactionId: string;
  createdAt: string;
}

export interface RejectedPayment {
  plan: string;
  transactionId: string;
  reviewNote: string;
}

export interface MyPackage {
  plan: PlanId | null;
  endsAt: string | null;
  pending: PendingPayment | null;
  lastRejected: RejectedPayment | null;
  logo: string;
  // null until docs/sql/0023_admin_watermark.sql is applied.
  watermark: string | null;
  bank: BankDetails;
}

const myPackageSchema = z.object({
  plan: z.enum(["basic", "pro"]).nullable(),
  ends_at: z.string().nullable(),
  pending: z
    .object({ plan: z.string(), amount: z.number(), transaction_id: z.string(), created_at: z.string() })
    .nullable(),
  last_rejected: z.object({ plan: z.string(), transaction_id: z.string(), review_note: z.string() }).nullable(),
  logo: z.string(),
  watermark: z.string().optional(),
  bank: z
    .object({ bank_name: z.string(), account_title: z.string(), account_number: z.string(), note: z.string() })
    .nullable(),
});

export function parseMyPackage(data: Json): MyPackage {
  const parsed = myPackageSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Could not read your package. Reload the page and try again.");
  }
  const root = parsed.data;
  return {
    plan: root.plan,
    endsAt: root.ends_at,
    pending:
      root.pending === null
        ? null
        : {
            plan: root.pending.plan,
            amount: root.pending.amount,
            transactionId: root.pending.transaction_id,
            createdAt: root.pending.created_at,
          },
    lastRejected:
      root.last_rejected === null
        ? null
        : {
            plan: root.last_rejected.plan,
            transactionId: root.last_rejected.transaction_id,
            reviewNote: root.last_rejected.review_note,
          },
    logo: root.logo,
    watermark: root.watermark ?? null,
    bank: {
      bankName: root.bank?.bank_name ?? "",
      accountTitle: root.bank?.account_title ?? "",
      accountNumber: root.bank?.account_number ?? "",
      note: root.bank?.note ?? "",
    },
  };
}

export function useMyPackage(enabled: boolean): UseQueryResult<MyPackage> {
  return useQuery({
    queryKey: ["my-package"],
    enabled,
    queryFn: async (): Promise<MyPackage> => {
      const { data, error } = await getNeon().rpc("my_package");
      if (error !== null) {
        throw new Error(error.message);
      }
      return parseMyPackage(data);
    },
  });
}

// Logos are resized in the browser to at most 256 px; transparency is kept as PNG when small enough.
export async function prepareLogo(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Choose a JPG, PNG or WebP image");
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("Choose an image smaller than 10 MB");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (context === null) {
      throw new Error("Could not prepare this image. Try another file.");
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL("image/png");
    if (png.length <= 300_000) {
      return png;
    }
    const webp = canvas.toDataURL("image/webp", 0.85);
    if (webp.startsWith("data:image/webp") && webp.length <= 300_000) {
      return webp;
    }
    throw new Error("This logo is too detailed. Choose a simpler image.");
  } finally {
    bitmap.close();
  }
}
