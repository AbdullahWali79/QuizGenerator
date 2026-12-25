import { z } from "zod";
import { getNeon } from "@/integrations/neon/client";
import type { PlanId } from "./packages";

// Super admin controls for one admin, docs/sql/0026_super_admin_controls.sql.

// The ids must match the blocked_features check in docs/sql/0026.
export const FEATURES = [
  { id: "logo", label: "Own logo", plan: "pro" },
  { id: "watermark", label: "Own watermark", plan: "pro" },
  { id: "ai", label: "AI questions", plan: "premium" },
  { id: "bank", label: "Question bank", plan: "premium" },
  { id: "copy", label: "Quiz copy", plan: "premium" },
  { id: "analysis", label: "Question analysis", plan: "premium" },
  { id: "marks", label: "Marks and negative marking", plan: "premium" },
  { id: "certificate", label: "Certificates", plan: "premium" },
] as const;

export type FeatureId = (typeof FEATURES)[number]["id"];
export type FeatureSet = ReadonlySet<FeatureId>;

export const NO_FEATURES: FeatureSet = new Set();

// What this admin may use now: the features of their plan without the ones the super admin switched off.
export function openFeatures(plan: PlanId | null | undefined, blocked: ReadonlyArray<string>): FeatureSet {
  return new Set(
    FEATURES.flatMap(({ id, plan: needs }) =>
      (plan === "premium" || plan === needs) && !blocked.includes(id) ? [id] : [],
    ),
  );
}

export interface AdminControls {
  blocked: Array<FeatureId>;
  hideStudentWatermark: boolean;
  hideAppBranding: boolean;
  // null = the package's own limit, 0 = no limit.
  quizLimit: number | null;
  studentLimit: number | null;
  // null = 300 a month; there is no "no limit" because each AI question costs money.
  aiLimit: number | null;
}

const controlsSchema = z.object({
  blocked_features: z.array(z.enum(FEATURES.map((feature) => feature.id))),
  hide_student_watermark: z.boolean(),
  hide_app_branding: z.boolean(),
  package_quiz_limit: z.number().nullable(),
  package_student_limit: z.number().nullable(),
  package_ai_limit: z.number().nullable(),
});

export async function fetchAdminControls(email: string): Promise<AdminControls> {
  const { data, error } = await getNeon()
    .from("admins")
    .select("blocked_features, hide_student_watermark, hide_app_branding, package_quiz_limit, package_student_limit, package_ai_limit")
    .eq("email", email)
    .single();
  if (error !== null) {
    // 42703: the columns do not exist yet.
    throw new Error(error.code === "42703" ? "Run docs/sql/0026_super_admin_controls.sql on the database first." : error.message);
  }
  const row = controlsSchema.parse(data);
  return {
    blocked: row.blocked_features,
    hideStudentWatermark: row.hide_student_watermark,
    hideAppBranding: row.hide_app_branding,
    quizLimit: row.package_quiz_limit,
    studentLimit: row.package_student_limit,
    aiLimit: row.package_ai_limit,
  };
}

export async function saveAdminControls(email: string, controls: AdminControls): Promise<void> {
  const { error } = await getNeon().rpc("set_admin_controls", {
    p_email: email,
    p_blocked: controls.blocked,
    p_hide_student_watermark: controls.hideStudentWatermark,
    p_hide_app_branding: controls.hideAppBranding,
    p_quiz_limit: controls.quizLimit,
    p_student_limit: controls.studentLimit,
    p_ai_limit: controls.aiLimit,
  });
  if (error !== null) {
    throw new Error(error.message);
  }
}

export async function removeAdminPackage(email: string): Promise<void> {
  const { error } = await getNeon().rpc("remove_admin_package", { p_email: email });
  if (error !== null) {
    throw new Error(error.message);
  }
}

// "" keeps the package's own limit.
export function parseLimit(text: string, min: number, max: number): number | null {
  if (text.trim() === "") {
    return null;
  }
  const value = Number(text);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Enter a whole number from ${min} to ${max}, or leave the limit empty`);
  }
  return value;
}

export interface QuizBranding {
  hideStudentWatermark: boolean;
  hideAppBranding: boolean;
}

const brandingSchema = z.object({ hide_student_watermark: z.boolean(), hide_app_branding: z.boolean() }).nullable();

export async function fetchQuizBranding(quizId: string): Promise<QuizBranding> {
  const { data, error } = await getNeon().rpc("quiz_branding", { p_quiz_id: quizId });
  // PGRST202: docs/sql/0026 is not applied yet, so nothing is hidden.
  if (error !== null && error.code !== "PGRST202") {
    throw new Error(error.message);
  }
  const row = error === null ? brandingSchema.parse(data) : null;
  return { hideStudentWatermark: row?.hide_student_watermark ?? false, hideAppBranding: row?.hide_app_branding ?? false };
}
