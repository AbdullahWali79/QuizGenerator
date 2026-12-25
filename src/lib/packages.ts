import { useQuery } from "@tanstack/react-query";
import type { UseQueryResult } from "@tanstack/react-query";
import { z } from "zod";
import { getNeon } from "@/integrations/neon/client";
import type { Json } from "@/integrations/neon/types";

export type PlanId = "basic" | "pro" | "premium";

export interface Plan {
  id: PlanId;
  name: string;
  price: number;
  features: ReadonlyArray<string>;
}

// Prices must match public.plan_price() in docs/sql/0021_admin_packages.sql, and the Basic limits
// must match public.stamp_package_limits() in docs/sql/0024_basic_limits.sql. Premium is added by
// docs/sql/0025_premium_package.sql, which also holds the monthly AI limit.
export const PLANS: ReadonlyArray<Plan> = [
  {
    id: "basic",
    name: "Basic",
    price: 1000,
    features: [
      "4 quizzes a month",
      "Up to 40 students in each quiz",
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
      "Everything in Basic, with unlimited quizzes and students",
      "Your own logo on your admin page",
      "Your own logo on the quiz page your students see",
      "Your own watermark on the quiz page and on all quiz PDFs",
      "Priority support from We Connect Innovative Solutions",
    ],
  },
  {
    id: "premium",
    name: "Premium",
    price: 3000,
    features: [
      "Everything in Pro",
      "AI writes questions from a topic or PDF notes, 300 a month",
      "Question bank by subject and chapter",
      "Copy an old quiz in one click",
      "Question analysis: hardest, easiest and most missed",
      "Negative marking and marks for each question",
      "Certificates with your logo for students who pass",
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
  // null means no limit (Pro, packages bought before the limits, or docs/sql/0024 not applied yet).
  quizLimit: number | null;
  studentLimit: number | null;
  quizzesUsed: number;
  pending: PendingPayment | null;
  lastRejected: RejectedPayment | null;
  logo: string;
  // null until docs/sql/0023_admin_watermark.sql is applied.
  watermark: string | null;
  bank: BankDetails;
  // Set by the super admin (docs/sql/0026_super_admin_controls.sql).
  blocked: ReadonlyArray<string>;
  hideAppBranding: boolean;
}

const myPackageSchema = z.object({
  plan: z.enum(["basic", "pro", "premium"]).nullable(),
  ends_at: z.string().nullable(),
  quiz_limit: z.number().nullish(),
  student_limit: z.number().nullish(),
  quizzes_used: z.number().optional(),
  pending: z
    .object({ plan: z.string(), amount: z.number(), transaction_id: z.string(), created_at: z.string() })
    .nullable(),
  last_rejected: z.object({ plan: z.string(), transaction_id: z.string(), review_note: z.string() }).nullable(),
  logo: z.string(),
  watermark: z.string().optional(),
  blocked: z.array(z.string()).optional(),
  hide_app_branding: z.boolean().optional(),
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
    quizLimit: root.quiz_limit ?? null,
    studentLimit: root.student_limit ?? null,
    quizzesUsed: root.quizzes_used ?? 0,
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
    blocked: root.blocked ?? [],
    hideAppBranding: root.hide_app_branding ?? false,
    bank: {
      bankName: root.bank?.bank_name ?? "",
      accountTitle: root.bank?.account_title ?? "",
      accountNumber: root.bank?.account_number ?? "",
      note: root.bank?.note ?? "",
    },
  };
}

export const EXPIRY_REMINDER_DAYS = 3;

export function daysLeft(endsAt: string, now: number = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(endsAt).getTime() - now) / 86_400_000));
}

// endsAt already includes a renewed month, so a renewed package is not reminded early.
export function needsExpiryReminder(pkg: Pick<MyPackage, "plan" | "endsAt" | "pending">, now: number = Date.now()): boolean {
  return pkg.plan !== null && pkg.endsAt !== null && pkg.pending === null && daysLeft(pkg.endsAt, now) <= EXPIRY_REMINDER_DAYS;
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
