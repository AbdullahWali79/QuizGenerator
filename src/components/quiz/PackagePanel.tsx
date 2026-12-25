import { useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Clock, CreditCard, ImagePlus, Trash2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getNeon } from "@/integrations/neon/client";
import { openFeatures } from "@/lib/admin-controls";
import { PLANS, daysLeft, formatRupees, needsExpiryReminder, planName, prepareLogo } from "@/lib/packages";
import type { MyPackage, PlanId } from "@/lib/packages";
import { MAX_WATERMARK_LENGTH } from "@/lib/watermark";

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
}

function ExpiryReminder({ endsAt, onRenew }: { endsAt: string; onRenew: () => void }): ReactElement {
  const left = daysLeft(endsAt);
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
      <AlertTriangle className="size-5 shrink-0 text-amber-600" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">
          {left <= 1 ? "Your package ends in less than a day" : `Your package ends in ${left} days`}
        </p>
        <p className="text-muted-foreground">
          Renew before {formatDate(endsAt)} to keep starting quizzes. The new month is added after this one, so you lose no days.
        </p>
      </div>
      <Button size="sm" onClick={onRenew}>Renew now</Button>
    </div>
  );
}

function StatusBanner({ pkg }: { pkg: MyPackage }): ReactElement {
  if (pkg.plan !== null && pkg.endsAt !== null) {
    const left = daysLeft(pkg.endsAt);
    return (
      <div className="flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" />
        <div>
          <p className="font-semibold">{planName(pkg.plan)} package is active</p>
          <p className="text-sm text-muted-foreground">
            Open until {formatDate(pkg.endsAt)} ({left} day{left === 1 ? "" : "s"} left). Pay again before it ends to add another month.
          </p>
          {pkg.quizLimit === null ? null : (
            <p className="mt-1 text-sm font-medium">
              {Math.min(pkg.quizzesUsed, pkg.quizLimit)} of {pkg.quizLimit} quizzes started this month
              {pkg.studentLimit === null ? "" : `, up to ${pkg.studentLimit} students in each quiz`}
            </p>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
      <XCircle className="mt-0.5 size-5 shrink-0 text-destructive" />
      <div>
        <p className="font-semibold">No active package</p>
        <p className="text-sm text-muted-foreground">
          Buy a monthly package to create and start quizzes. Your old quizzes and results stay available.
        </p>
      </div>
    </div>
  );
}

function BuyForm({ pkg }: { pkg: MyPackage }): ReactElement {
  const queryClient = useQueryClient();
  const [plan, setPlan] = useState<PlanId>(pkg.plan ?? "basic");
  const [transactionId, setTransactionId] = useState("");
  const [bankName, setBankName] = useState("");
  const [holder, setHolder] = useState("");
  const send = useMutation({
    mutationFn: async () => {
      const { error } = await getNeon().rpc("request_package", {
        p_plan: plan,
        p_transaction_id: transactionId.trim(),
        p_bank_name: bankName.trim(),
        p_account_holder: holder.trim(),
      });
      if (error !== null) {
        throw new Error(error.message);
      }
    },
    onSuccess: () => {
      toast.success("Payment sent for verification. Your package opens once the super admin verifies it.");
      setTransactionId("");
      setBankName("");
      setHolder("");
      void queryClient.invalidateQueries({ queryKey: ["my-package"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  const bank = pkg.bank;
  const hasBank = bank.accountNumber !== "";
  const chosen = PLANS.find((p) => p.id === plan);
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label="Package">
        {PLANS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={plan === p.id}
            onClick={() => {
              setPlan(p.id);
            }}
            className={`flex flex-col rounded-xl border-2 p-4 text-left transition-colors ${plan === p.id ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/40"}`}
          >
            <div className="flex w-full items-baseline justify-between gap-2">
              <span className="font-display text-lg font-semibold">{p.name}</span>
              <span className="font-semibold text-primary">
                {formatRupees(p.price)}
                <span className="text-xs font-normal text-muted-foreground"> / month</span>
              </span>
            </div>
            <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
              {p.features.map((f) => (
                <li key={f} className="flex gap-2">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                  {f}
                </li>
              ))}
            </ul>
          </button>
        ))}
      </div>
      <div className="rounded-xl border border-border bg-muted/40 p-4 text-sm">
        <p className="font-semibold">1. Send {chosen === undefined ? "" : formatRupees(chosen.price)} to this account</p>
        {hasBank ? (
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">Bank</dt>
            <dd className="font-medium">{bank.bankName}</dd>
            <dt className="text-muted-foreground">Account title</dt>
            <dd className="font-medium">{bank.accountTitle}</dd>
            <dt className="text-muted-foreground">Account / IBAN</dt>
            <dd className="break-all font-mono font-medium">{bank.accountNumber}</dd>
          </dl>
        ) : (
          <p className="mt-2 text-muted-foreground">The payment account is not set yet. Contact We Connect Innovative Solutions.</p>
        )}
        {bank.note === "" ? null : <p className="mt-2 text-muted-foreground">{bank.note}</p>}
      </div>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <p className="text-sm font-semibold">2. Tell us about your payment</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="pay-txn">Transaction ID</Label>
            <Input id="pay-txn" value={transactionId} maxLength={100} onChange={(e) => { setTransactionId(e.target.value); }} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pay-bank">Bank you sent from</Label>
            <Input id="pay-bank" value={bankName} maxLength={100} placeholder="e.g. Meezan Bank, JazzCash" onChange={(e) => { setBankName(e.target.value); }} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="pay-holder">Account holder name</Label>
            <Input id="pay-holder" value={holder} maxLength={100} onChange={(e) => { setHolder(e.target.value); }} />
          </div>
        </div>
        <Button type="submit" disabled={send.isPending || !hasBank}>
          <CreditCard className="size-4" /> {send.isPending ? "Sending..." : `Send for verification (${planName(plan)})`}
        </Button>
      </form>
    </div>
  );
}

function LogoEditor({ pkg }: { pkg: MyPackage }): ReactElement {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: async (file: File | null) => {
      const logo = file === null ? "" : await prepareLogo(file);
      const { error } = await getNeon().rpc("set_admin_logo", { p_logo: logo });
      if (error !== null) {
        throw new Error(error.message);
      }
    },
    onSuccess: () => {
      toast.success("Logo saved");
      void queryClient.invalidateQueries({ queryKey: ["my-package"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border p-4">
      <div className="grid size-16 place-items-center overflow-hidden rounded-lg border border-border bg-background">
        {pkg.logo === "" ? (
          <ImagePlus className="size-6 text-muted-foreground" />
        ) : (
          <img src={pkg.logo} alt="Your logo" className="size-full object-contain" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Your logo</p>
        <p className="text-sm text-muted-foreground">Shown on your admin page and on the quiz page your students see.</p>
      </div>
      <div className="flex gap-2">
        <Button asChild size="sm" variant="outline" disabled={save.isPending}>
          <label className="cursor-pointer">
            <ImagePlus className="size-4" /> {pkg.logo === "" ? "Upload logo" : "Change logo"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.item(0) ?? null;
                e.target.value = "";
                if (file !== null) {
                  save.mutate(file);
                }
              }}
            />
          </label>
        </Button>
        {pkg.logo === "" ? null : (
          <Button size="sm" variant="ghost" className="text-destructive" disabled={save.isPending} onClick={() => { save.mutate(null); }}>
            <Trash2 className="size-4" /> Remove
          </Button>
        )}
      </div>
    </div>
  );
}

function WatermarkEditor({ saved }: { saved: string }): ReactElement {
  const queryClient = useQueryClient();
  const [text, setText] = useState(saved);
  const save = useMutation({
    mutationFn: async (value: string) => {
      const { error } = await getNeon().rpc("set_admin_watermark", { p_text: value });
      if (error !== null) {
        throw new Error(error.message);
      }
    },
    onSuccess: (_, value) => {
      setText(value);
      toast.success(value === "" ? "Watermark removed" : "Watermark saved");
      void queryClient.invalidateQueries({ queryKey: ["my-package"] });
      void queryClient.invalidateQueries({ queryKey: ["quiz-watermark"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  return (
    <form
      className="space-y-3 rounded-xl border border-border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(text.trim());
      }}
    >
      <div>
        <Label htmlFor="own-watermark" className="text-base font-semibold">Your watermark</Label>
        <p className="text-sm text-muted-foreground">
          Optional. Shown faintly on the quiz page your students see and on every page of your quiz PDFs.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input
          id="own-watermark"
          dir="auto"
          className="min-w-48 flex-1"
          value={text}
          maxLength={MAX_WATERMARK_LENGTH}
          placeholder="e.g. your school name"
          onChange={(e) => { setText(e.target.value); }}
        />
        <Button type="submit" size="sm" variant="outline" className="h-9" disabled={save.isPending || text.trim() === saved}>
          {save.isPending ? "Saving..." : "Save watermark"}
        </Button>
        {saved === "" ? null : (
          <Button type="button" size="sm" variant="ghost" className="h-9 text-destructive" disabled={save.isPending} onClick={() => { save.mutate(""); }}>
            <Trash2 className="size-4" /> Remove
          </Button>
        )}
      </div>
    </form>
  );
}

export function PackagePanel({ pkg, title = "Your package" }: { pkg: MyPackage; title?: string }): ReactElement {
  const [showBuy, setShowBuy] = useState(false);
  const canBuy = pkg.pending === null;
  const features = openFeatures(pkg.plan, pkg.blocked);
  const buyOpen = canBuy && (pkg.plan === null || showBuy);
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold">{title}</h2>
        {pkg.plan !== null && canBuy ? (
          <Button size="sm" variant="outline" onClick={() => { setShowBuy(!showBuy); }}>
            {showBuy ? "Close" : "Renew or upgrade"}
          </Button>
        ) : null}
      </div>
      {pkg.endsAt !== null && !showBuy && needsExpiryReminder(pkg) ? (
        <ExpiryReminder endsAt={pkg.endsAt} onRenew={() => { setShowBuy(true); }} />
      ) : null}
      <StatusBanner pkg={pkg} />
      {pkg.pending === null ? null : (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
          <Clock className="mt-0.5 size-5 shrink-0 text-amber-600" />
          <div className="text-sm">
            <p className="font-semibold">Payment waiting for verification</p>
            <p className="text-muted-foreground">
              {planName(pkg.pending.plan)} · {formatRupees(pkg.pending.amount)} · Transaction ID{" "}
              <span className="font-mono">{pkg.pending.transactionId}</span>. The super admin will verify it and open your package for one month.
            </p>
          </div>
        </div>
      )}
      {pkg.lastRejected === null || pkg.pending !== null ? null : (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p className="font-semibold text-destructive">
            Payment with transaction ID <span className="font-mono">{pkg.lastRejected.transactionId}</span> was not verified
          </p>
          {pkg.lastRejected.reviewNote === "" ? null : <p className="text-muted-foreground">{pkg.lastRejected.reviewNote}</p>}
        </div>
      )}
      {buyOpen ? <BuyForm pkg={pkg} /> : null}
      {features.has("logo") ? <LogoEditor pkg={pkg} /> : null}
      {features.has("watermark") && pkg.watermark !== null ? <WatermarkEditor saved={pkg.watermark} /> : null}
    </section>
  );
}
