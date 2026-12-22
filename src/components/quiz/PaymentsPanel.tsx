import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Save, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getNeon } from "@/integrations/neon/client";
import { formatRupees, planName, useMyPackage } from "@/lib/packages";

function BankSettings(): ReactElement {
  const queryClient = useQueryClient();
  const pkg = useMyPackage(true);
  const [bankName, setBankName] = useState("");
  const [title, setTitle] = useState("");
  const [account, setAccount] = useState("");
  const [note, setNote] = useState("");
  const loaded = pkg.data?.bank;
  useEffect(() => {
    if (loaded !== undefined) {
      setBankName(loaded.bankName);
      setTitle(loaded.accountTitle);
      setAccount(loaded.accountNumber);
      setNote(loaded.note);
    }
  }, [loaded]);
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await getNeon().rpc("set_payment_info", {
        p_bank_name: bankName,
        p_account_title: title,
        p_account_number: account,
        p_note: note,
      });
      if (error !== null) {
        throw new Error(error.message);
      }
    },
    onSuccess: () => {
      toast.success("Payment account saved. Admins see it when they buy a package.");
      void queryClient.invalidateQueries({ queryKey: ["my-package"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <h2 className="font-display text-xl font-semibold">Payment account</h2>
      <p className="text-sm text-muted-foreground">Admins send package payments to this account.</p>
      <form
        className="mt-4 grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="bank-name">Bank</Label>
          <Input id="bank-name" value={bankName} maxLength={100} onChange={(e) => { setBankName(e.target.value); }} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="bank-title">Account title</Label>
          <Input id="bank-title" value={title} maxLength={100} onChange={(e) => { setTitle(e.target.value); }} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="bank-account">Account number / IBAN</Label>
          <Input id="bank-account" value={account} maxLength={100} onChange={(e) => { setAccount(e.target.value); }} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="bank-note">Note for admins (optional)</Label>
          <Input id="bank-note" value={note} maxLength={500} placeholder="e.g. JazzCash also accepted on ..." onChange={(e) => { setNote(e.target.value); }} />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={save.isPending}>
            <Save className="size-4" /> {save.isPending ? "Saving..." : "Save account"}
          </Button>
        </div>
      </form>
    </section>
  );
}

function statusBadge(status: string): ReactElement {
  if (status === "approved") {
    return <Badge>Verified</Badge>;
  }
  if (status === "rejected") {
    return <Badge variant="destructive">Rejected</Badge>;
  }
  return <Badge variant="secondary">Waiting</Badge>;
}

export function PaymentsPanel(): ReactElement {
  const queryClient = useQueryClient();
  const payments = useQuery({
    queryKey: ["package-payments"],
    queryFn: async () => {
      const { data, error } = await getNeon()
        .from("package_payments")
        .select("id, admin_email, plan, amount, transaction_id, bank_name, account_holder, status, review_note, created_at, starts_at, ends_at")
        .order("created_at", { ascending: false });
      if (error !== null) {
        throw new Error(error.message);
      }
      return data;
    },
  });
  const review = useMutation({
    mutationFn: async (args: { id: string; approve: boolean; note: string }) => {
      const { error } = await getNeon().rpc("review_package_payment", { p_id: args.id, p_approve: args.approve, p_note: args.note });
      if (error !== null) {
        throw new Error(error.message);
      }
      return args.approve;
    },
    onSuccess: (approved) => {
      toast.success(approved ? "Payment verified. The package is open for one month." : "Payment rejected");
      void queryClient.invalidateQueries({ queryKey: ["package-payments"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  const rows = payments.data ?? [];
  const pending = rows.filter((r) => r.status === "pending");
  const done = rows.filter((r) => r.status !== "pending");
  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-xl font-semibold">Waiting for verification ({pending.length})</h2>
        <p className="text-sm text-muted-foreground">Check each transaction in your bank account before you verify it.</p>
        {payments.error === null ? null : <p className="mt-2 text-sm text-destructive">Could not load payments: {payments.error.message}</p>}
        <div className="mt-4 space-y-3">
          {pending.length === 0 ? <p className="text-sm text-muted-foreground">No payments waiting.</p> : null}
          {pending.map((r) => (
            <div key={r.id} className="grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div className="min-w-0 text-sm">
                <p className="break-all font-semibold">{r.admin_email}</p>
                <p>
                  {planName(r.plan)} · <span className="font-semibold">{formatRupees(r.amount)}</span>
                </p>
                <p className="text-muted-foreground">
                  Transaction ID <span className="font-mono text-foreground">{r.transaction_id}</span> · {r.bank_name} · {r.account_holder}
                </p>
                <p className="text-xs text-muted-foreground">Sent {new Date(r.created_at).toLocaleString()}</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" disabled={review.isPending} onClick={() => { review.mutate({ id: r.id, approve: true, note: "" }); }}>
                  <Check className="size-4" /> Verify
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive"
                  disabled={review.isPending}
                  onClick={() => {
                    const note = window.prompt("Reason shown to the admin (optional)", "Payment not received") ?? null;
                    if (note !== null) {
                      review.mutate({ id: r.id, approve: false, note });
                    }
                  }}
                >
                  <X className="size-4" /> Reject
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>
      <BankSettings />
      <section className="overflow-auto rounded-xl border border-border bg-card">
        <h2 className="p-4 font-display text-lg font-semibold">Payment history</h2>
        <table className="w-full text-sm">
          <thead className="bg-muted text-left">
            <tr>
              <th className="p-3">Admin</th>
              <th className="p-3">Package</th>
              <th className="p-3">Transaction</th>
              <th className="p-3">Status</th>
              <th className="p-3">Open until</th>
            </tr>
          </thead>
          <tbody>
            {done.map((r) => (
              <tr key={r.id} className="border-t border-border">
                <td className="break-all p-3">{r.admin_email}</td>
                <td className="p-3">
                  {planName(r.plan)} · {formatRupees(r.amount)}
                </td>
                <td className="p-3">
                  <div className="font-mono">{r.transaction_id}</div>
                  <div className="text-xs text-muted-foreground">
                    {r.bank_name} · {r.account_holder}
                  </div>
                </td>
                <td className="p-3">
                  {statusBadge(r.status)}
                  {r.review_note === "" ? null : <div className="text-xs text-muted-foreground">{r.review_note}</div>}
                </td>
                <td className="whitespace-nowrap p-3 text-xs">{r.ends_at === null ? "—" : new Date(r.ends_at).toLocaleDateString()}</td>
              </tr>
            ))}
            {done.length === 0 ? (
              <tr>
                <td className="p-3 text-muted-foreground" colSpan={5}>
                  No verified or rejected payments yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </div>
  );
}
