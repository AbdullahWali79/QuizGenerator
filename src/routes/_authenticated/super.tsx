import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Download, UserPlus } from "lucide-react";
import { AdminFilterBar, DeleteAdminButton, EditAdminButton } from "@/components/quiz/AdminTools";
import { AdminControlsButton } from "@/components/quiz/AdminControls";
import { AdminCleanup } from "@/components/quiz/AdminCleanup";
import { AppHeader } from "@/components/quiz/AppHeader";
import { PaymentsPanel } from "@/components/quiz/PaymentsPanel";
import { SuperQuizDetail, SuperQuizTable } from "@/components/quiz/SuperQuizBrowser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getNeon } from "@/integrations/neon/client";
import { useMe } from "@/lib/session";
import { EMPTY_ADMIN_FILTER, filterAdmins, isValidAdminEmail, normalizeAdminEmail } from "@/lib/admin-filter";
import type { AdminFilter } from "@/lib/admin-filter";
import { downloadCsv } from "@/lib/results-pdf";
import { finalScore } from "@/lib/quiz-results";
import { planName } from "@/lib/packages";

export const Route = createFileRoute("/_authenticated/super")({
  head: () => ({
    meta: [
      { title: "Super Admin — Quiz-WCIS" },
      { name: "description", content: "Manage admins, all quizzes, and student records." },
      { property: "og:title", content: "Super Admin — Quiz-WCIS" },
      { property: "og:description", content: "Manage admins, all quizzes, and student records." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SuperPage,
});

function SuperPage(): ReactElement {
  const { data } = useMe();
  if (data === undefined) {
    return <div className="p-8 text-muted-foreground">Loading...</div>;
  }
  if (data.role !== "super_admin") {
    return <Navigate to="/dashboard" replace />;
  }
  return (
    <div className="min-h-screen">
      <AppHeader subtitle="Super Admin" email={data.email} />
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Tabs defaultValue="admins">
          <TabsList>
            <TabsTrigger value="admins">Admins</TabsTrigger>
            <TabsTrigger value="quizzes">All quizzes</TabsTrigger>
            <TabsTrigger value="students">All students</TabsTrigger>
            <TabsTrigger value="payments">Payments</TabsTrigger>
          </TabsList>
          <TabsContent value="admins" className="mt-6">
            <AdminsPanel />
          </TabsContent>
          <TabsContent value="quizzes" className="mt-6">
            <QuizzesPanel />
          </TabsContent>
          <TabsContent value="students" className="mt-6">
            <StudentsPanel />
          </TabsContent>
          <TabsContent value="payments" className="mt-6">
            <PaymentsPanel />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

function QuizzesPanel(): ReactElement {
  const [quizId, setQuizId] = useState<string | null>(null);
  if (quizId !== null) {
    return <SuperQuizDetail quizId={quizId} backLabel="All quizzes" onBack={() => { setQuizId(null); }} />;
  }
  return <SuperQuizTable adminEmail={null} onOpen={setQuizId} />;
}

function AdminQuizzes({ admin, onBack }: { admin: { email: string; name: string }; onBack: () => void }): ReactElement {
  const [quizId, setQuizId] = useState<string | null>(null);
  if (quizId !== null) {
    return <SuperQuizDetail quizId={quizId} backLabel={`${admin.name} quizzes`} onBack={() => { setQuizId(null); }} />;
  }
  return (
    <div className="space-y-4">
      <Button size="sm" variant="ghost" onClick={onBack}>
        <ArrowLeft className="size-4" /> All admins
      </Button>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold">{admin.name}</h2>
          <p className="break-all text-sm text-muted-foreground">{admin.email}</p>
        </div>
        <AdminCleanup adminEmail={admin.email} />
      </div>
      <SuperQuizTable adminEmail={admin.email} onOpen={setQuizId} />
    </div>
  );
}

function packageLabel(rows: Array<{ plan: string; ends_at: string | null }>): string {
  if (rows.length === 0) {
    return "None";
  }
  const plan = ["premium", "pro"].find((id) => rows.some((r) => r.plan === id)) ?? "basic";
  const last = rows.reduce((max, r) => (r.ends_at !== null && r.ends_at > max ? r.ends_at : max), "");
  return `${planName(plan)} until ${new Date(last).toLocaleDateString()}`;
}

function AdminsPanel(): ReactElement {
  const [selected, setSelected] = useState<{ email: string; name: string } | null>(null);
  if (selected !== null) {
    return <AdminQuizzes admin={selected} onBack={() => { setSelected(null); }} />;
  }
  return <AdminsList onSelect={setSelected} />;
}

function AdminsList({ onSelect }: { onSelect: (admin: { email: string; name: string }) => void }): ReactElement {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [filter, setFilter] = useState<AdminFilter>(EMPTY_ADMIN_FILTER);
  const admins = useQuery({
    queryKey: ["admins"],
    queryFn: async () => {
      const [a, q, t, pay] = await Promise.all([
        getNeon().from("admins").select("email, display_name, active, created_at").order("created_at", { ascending: false }),
        getNeon().from("quizzes").select("id, admin_email"),
        getNeon().from("attempts").select("quiz_id"),
        getNeon().from("package_payments").select("admin_email, plan, ends_at").eq("status", "approved").gt("ends_at", new Date().toISOString()),
      ]);
      if (a.error !== null) {
        throw new Error(a.error.message);
      }
      // Quiz counts decide whether an admin may be deleted, so never show them from a failed read.
      if (q.error !== null) {
        throw new Error(q.error.message);
      }
      const quizOwner = new Map<string, string>();
      for (const row of q.data ?? []) {
        quizOwner.set(row.id, row.admin_email);
      }
      return a.data.map((ad) => ({
        email: ad.email,
        display_name: ad.display_name,
        active: ad.active,
        quizzes: (q.data ?? []).filter((x) => x.admin_email === ad.email).length,
        attempts: (t.data ?? []).filter((x) => quizOwner.get(x.quiz_id) === ad.email).length,
        package: packageLabel((pay.data ?? []).filter((x) => x.admin_email === ad.email)),
      }));
    },
  });
  const add = useMutation({
    mutationFn: async () => {
      const clean = normalizeAdminEmail(email);
      if (!isValidAdminEmail(clean)) {
        throw new Error("Enter a valid email address");
      }
      const { error } = await getNeon().from("admins").insert({ email: clean, display_name: name.trim() });
      if (error !== null) {
        throw new Error(error.code === "23505" ? "This admin already exists" : error.message);
      }
    },
    onSuccess: () => {
      toast.success("Admin added — they can now sign in with this Gmail account");
      setEmail("");
      setName("");
      void queryClient.invalidateQueries({ queryKey: ["admins"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  const toggle = useMutation({
    mutationFn: async (args: { email: string; active: boolean }) => {
      const { error } = await getNeon().from("admins").update({ active: args.active }).eq("email", args.email);
      if (error !== null) {
        throw new Error(error.message);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admins"] });
    },
  });
  const allAdmins = admins.data ?? [];
  const shownAdmins = filterAdmins(allAdmins, filter);
  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-xl font-semibold">Add a new admin</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-[2fr_2fr_auto]">
          <Input placeholder="admin@gmail.com" value={email} onChange={(e) => { setEmail(e.target.value); }} />
          <Input placeholder="Name (optional)" value={name} onChange={(e) => { setName(e.target.value); }} />
          <Button disabled={add.isPending} onClick={() => { add.mutate(); }}>
            <UserPlus className="size-4" /> Add admin
          </Button>
        </div>
      </section>
      <AdminFilterBar filter={filter} onChange={setFilter} shown={shownAdmins.length} total={allAdmins.length} />
      {admins.error === null ? null : (
        <p className="text-sm text-destructive">Could not load admins: {admins.error.message}</p>
      )}
      <section className="overflow-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left">
            <tr>
              <th className="p-3">Admin</th>
              <th className="p-3">Quizzes</th>
              <th className="p-3">Student attempts</th>
              <th className="p-3">Package</th>
              <th className="p-3">Active</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {shownAdmins.map((a) => (
              <tr key={a.email} className="border-t border-border hover:bg-muted/50">
                <td className="p-3">
                  <button
                    type="button"
                    className="text-left"
                    onClick={() => { onSelect({ email: a.email, name: a.display_name === "" ? a.email : a.display_name }); }}
                  >
                    <div className="font-medium text-primary underline-offset-2 hover:underline">{a.display_name === "" ? a.email : a.display_name}</div>
                    <div className="text-xs text-muted-foreground">{a.email}</div>
                  </button>
                </td>
                <td className="p-3">
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`View quizzes of ${a.email}`}
                    onClick={() => { onSelect({ email: a.email, name: a.display_name === "" ? a.email : a.display_name }); }}
                  >
                    {a.quizzes}
                  </Button>
                </td>
                <td className="p-3">{a.attempts}</td>
                <td className="p-3 text-xs">{a.package}</td>
                <td className="p-3">
                  <Switch
                    checked={a.active}
                    aria-label={`${a.email} active`}
                    onCheckedChange={(v) => { toggle.mutate({ email: a.email, active: v }); }}
                  />
                </td>
                <td className="p-3">
                  <div className="flex justify-end gap-1">
                    <AdminControlsButton email={a.email} packageText={a.package} />
                    <EditAdminButton admin={a} />
                    <DeleteAdminButton admin={a} />
                  </div>
                </td>
              </tr>
            ))}
            {admins.isSuccess && shownAdmins.length === 0 ? (
              <tr>
                <td className="p-3 text-muted-foreground" colSpan={6}>
                  {allAdmins.length === 0 ? "No admins yet." : "No admins match this filter."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function StudentsPanel(): ReactElement {
  const [quizId, setQuizId] = useState<string | null>(null);
  const all = useQuery({
    queryKey: ["all-attempts"],
    queryFn: async () => {
      const { data, error } = await getNeon()
        .from("attempts")
        // "*" also works before docs/sql/0025 adds marks and max_marks.
        .select("*, quizzes(title, admin_email)")
        .order("submitted_at", { ascending: false });
      if (error !== null) {
        throw new Error(error.message);
      }
      return data;
    },
  });
  const rows = all.data ?? [];
  if (quizId !== null) {
    return <SuperQuizDetail quizId={quizId} backLabel="All students" onBack={() => { setQuizId(null); }} />;
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <p className="text-sm text-muted-foreground">{rows.length} recorded attempts</p>
        <Button
          disabled={rows.length === 0}
          onClick={() => {
            downloadCsv(
              "all-students.csv",
              ["Name", "Roll No", "Email", "Quiz", "Admin", "Marks", "Total", "Date"],
              rows.map((r) => [
                r.student_name,
                r.roll_number,
                r.email,
                r.quizzes?.title ?? "",
                r.quizzes?.admin_email ?? "",
                String(finalScore(r).score),
                String(finalScore(r).total),
                new Date(r.submitted_at).toLocaleString(),
              ]),
            );
          }}
        >
          <Download className="size-4" /> Download all (Excel/CSV)
        </Button>
      </div>
      <div className="max-h-[60vh] overflow-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-muted text-left">
            <tr>
              <th className="p-3">Student</th>
              <th className="p-3">Roll No</th>
              <th className="p-3">Quiz</th>
              <th className="p-3">Marks</th>
              <th className="p-3">Submitted</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-border">
                <td className="p-3">
                  <div>{r.student_name}</div>
                  <div className="text-xs text-muted-foreground">{r.email}</div>
                </td>
                <td className="p-3">{r.roll_number}</td>
                <td className="p-3">
                  <button type="button" className="text-left text-primary underline-offset-2 hover:underline" onClick={() => { setQuizId(r.quiz_id); }}>
                    {r.quizzes?.title ?? "Open quiz"}
                  </button>
                  <div className="text-xs text-muted-foreground">{r.quizzes?.admin_email ?? ""}</div>
                </td>
                <td className="p-3 font-medium">{finalScore(r).score} / {finalScore(r).total}</td>
                <td className="p-3 whitespace-nowrap text-xs">{new Date(r.submitted_at).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
