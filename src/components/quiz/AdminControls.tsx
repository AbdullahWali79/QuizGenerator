import { useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PackageX, SlidersHorizontal } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FEATURES, fetchAdminControls, parseLimit, removeAdminPackage, saveAdminControls } from "@/lib/admin-controls";
import type { AdminControls } from "@/lib/admin-controls";

function SwitchRow({ id, label, hint, checked, onChange }: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}): ReactElement {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <Label htmlFor={id}>{label}</Label>
        {hint === undefined ? null : <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function LimitRow({ id, label, hint, value, onChange }: {
  id: string;
  label: string;
  hint: string;
  value: string;
  onChange: (next: string) => void;
}): ReactElement {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <Label htmlFor={id}>{label}</Label>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Input id={id} type="number" min={0} className="w-28 shrink-0" placeholder="Package" value={value} onChange={(e) => { onChange(e.target.value); }} />
    </div>
  );
}

function limitText(limit: number | null): string {
  return limit === null ? "" : String(limit);
}

function ControlsForm({ email, saved, onDone }: { email: string; saved: AdminControls; onDone: () => void }): ReactElement {
  const queryClient = useQueryClient();
  const [blocked, setBlocked] = useState(saved.blocked);
  const [studentWatermark, setStudentWatermark] = useState(!saved.hideStudentWatermark);
  const [appBranding, setAppBranding] = useState(!saved.hideAppBranding);
  const [quizLimit, setQuizLimit] = useState(limitText(saved.quizLimit));
  const [studentLimit, setStudentLimit] = useState(limitText(saved.studentLimit));
  const [aiLimit, setAiLimit] = useState(limitText(saved.aiLimit));
  const save = useMutation({
    mutationFn: async () => {
      await saveAdminControls(email, {
        blocked,
        hideStudentWatermark: !studentWatermark,
        hideAppBranding: !appBranding,
        quizLimit: parseLimit(quizLimit, 0, 100_000),
        studentLimit: parseLimit(studentLimit, 0, 100_000),
        aiLimit: parseLimit(aiLimit, 1, 5000),
      });
    },
    onSuccess: async () => {
      toast.success("Saved");
      await queryClient.invalidateQueries({ queryKey: ["admin-controls", email] });
      onDone();
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <section className="space-y-3">
        <h3 className="font-semibold">Watermark and branding, on any package</h3>
        <SwitchRow
          id="control-student-watermark"
          label="Student watermark"
          hint="The student's name, roll number and email behind the quiz. It shows who leaked a photo of the screen."
          checked={studentWatermark}
          onChange={setStudentWatermark}
        />
        <SwitchRow
          id="control-app-branding"
          label="Quiz-WCIS and We Connect branding"
          hint="On this admin's page, their quiz pages and their PDFs."
          checked={appBranding}
          onChange={setAppBranding}
        />
      </section>
      <section className="space-y-3">
        <h3 className="font-semibold">Package features</h3>
        <p className="text-xs text-muted-foreground">
          Switch one off to take it away. A feature that is on still needs the package shown beside it.
        </p>
        {FEATURES.map((feature) => (
          <SwitchRow
            key={feature.id}
            id={`control-${feature.id}`}
            label={`${feature.label} (${feature.plan === "pro" ? "Pro, Premium" : "Premium"})`}
            checked={!blocked.includes(feature.id)}
            onChange={(on) => { setBlocked(on ? blocked.filter((id) => id !== feature.id) : [...blocked, feature.id]); }}
          />
        ))}
      </section>
      <section className="space-y-3">
        <h3 className="font-semibold">Limits</h3>
        <LimitRow id="control-quizzes" label="Quizzes a month" hint="Empty = as in the package, 0 = no limit" value={quizLimit} onChange={setQuizLimit} />
        <LimitRow id="control-students" label="Students in each quiz" hint="Empty = as in the package, 0 = no limit" value={studentLimit} onChange={setStudentLimit} />
        <LimitRow id="control-ai" label="AI questions a month" hint="Empty = 300, at most 5000" value={aiLimit} onChange={setAiLimit} />
      </section>
      <DialogFooter>
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving..." : "Save"}</Button>
      </DialogFooter>
    </form>
  );
}

function RemovePackage({ email, packageText }: { email: string; packageText: string }): ReactElement {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: () => removeAdminPackage(email),
    onSuccess: () => {
      toast.success("Package removed");
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["admins"] });
      void queryClient.invalidateQueries({ queryKey: ["package-payments"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  const hasPackage = packageText !== "None";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
      <div className="text-sm">
        <p className="font-semibold">Package</p>
        <p className="text-muted-foreground">{hasPackage ? packageText : "No open package"}</p>
      </div>
      {hasPackage ? (
        <Button type="button" size="sm" variant="outline" className="text-destructive" onClick={() => { setOpen(true); }}>
          <PackageX className="size-4" /> Remove package
        </Button>
      ) : null}
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!remove.isPending) {
            setOpen(next);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-all">Remove the package of {email}?</AlertDialogTitle>
            <AlertDialogDescription>
              It ends now, with every month already paid for, and cannot be brought back without a new payment. They can no
              longer create or start quizzes. A live quiz runs on, and old quizzes and results stay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={remove.isPending} onClick={() => { remove.mutate(); }}>
              {remove.isPending ? "Removing..." : "Remove package"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function AdminControlsButton({ email, packageText }: { email: string; packageText: string }): ReactElement {
  const [open, setOpen] = useState(false);
  const controls = useQuery({
    queryKey: ["admin-controls", email],
    enabled: open,
    // Always start the form from what is saved now.
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: () => fetchAdminControls(email),
  });
  return (
    <>
      <Button size="sm" variant="ghost" title="Package, features and limits" aria-label={`Package, features and limits of ${email}`} onClick={() => { setOpen(true); }}>
        <SlidersHorizontal className="size-4" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Package, features and limits</DialogTitle>
            <DialogDescription className="break-all">{email}</DialogDescription>
          </DialogHeader>
          {controls.error === null ? null : <p className="text-sm text-destructive">Could not load the settings: {controls.error.message}</p>}
          {controls.isPending ? <p className="text-sm text-muted-foreground">Loading...</p> : null}
          {controls.data === undefined || controls.isFetching ? null : (
            <>
              <RemovePackage email={email} packageText={packageText} />
              <ControlsForm email={email} saved={controls.data} onDone={() => { setOpen(false); }} />
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
