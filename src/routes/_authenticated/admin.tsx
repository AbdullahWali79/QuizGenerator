import { createFileRoute, Navigate } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { AppHeader } from "@/components/quiz/AppHeader";
import { PackagePanel } from "@/components/quiz/PackagePanel";
import { QuizManager } from "@/components/quiz/QuizManager";
import { openFeatures } from "@/lib/admin-controls";
import { useMyPackage } from "@/lib/packages";
import { useMe } from "@/lib/session";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Admin — Quiz-WCIS" },
      { name: "description", content: "Manage your Excel quizzes and student results." },
      { property: "og:title", content: "Admin — Quiz-WCIS" },
      { property: "og:description", content: "Manage your Excel quizzes and student results." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminPage,
});

function AdminPage(): ReactElement {
  const { data } = useMe();
  const pkg = useMyPackage(data?.role === "admin");
  if (data === undefined) {
    return <div className="p-8 text-muted-foreground">Loading...</div>;
  }
  if (data.role !== "admin") {
    return <Navigate to="/dashboard" replace />;
  }
  const features = openFeatures(pkg.data?.plan, pkg.data?.blocked ?? []);
  return (
    <div className="min-h-screen">
      <AppHeader subtitle="Admin" email={data.email} logo={features.has("logo") ? pkg.data?.logo ?? "" : ""} hideBrand={pkg.data?.hideAppBranding ?? false} />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        {pkg.error === null ? null : <p className="text-sm text-destructive">Could not load your package: {pkg.error.message}</p>}
        {pkg.data === undefined ? null : <PackagePanel pkg={pkg.data} />}
        <QuizManager canCreate adminFilter={data.email} packageOpen={pkg.data?.plan !== null && pkg.data?.plan !== undefined} features={features} />
      </main>
    </div>
  );
}
