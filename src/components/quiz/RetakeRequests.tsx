import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { focusEventLabel } from "@/lib/quiz-session";

// Interruptions a student cannot cause on purpose from inside focus mode: a lost connection or a
// power cut / crash that reopened the quiz. These are safe to approve together after an outage.
const CONNECTION_EVENTS = new Set(["session_reopened"]);

export function RetakeRequests({ quizId }: { quizId: string }): ReactElement {
  const queryClient = useQueryClient();
  const requests = useQuery({
    queryKey: ["retake-requests", quizId],
    refetchInterval: 3000,
    queryFn: async () => {
      const { data, error } = await supabase.from("quiz_student_sessions")
        .select("user_id, email, student_name, roll_number, requested_at, attempt_number")
        .eq("quiz_id", quizId).eq("status", "requested").order("requested_at");
      if (error !== null) {
        throw new Error(error.message);
      }
      if (data.length === 0) {
        return [];
      }
      const { data: events, error: eventsError } = await supabase.from("quiz_focus_violations")
        .select("user_id, event_type, occurred_at")
        .eq("quiz_id", quizId).in("user_id", data.map((request) => request.user_id))
        .order("occurred_at", { ascending: false });
      if (eventsError !== null) {
        throw new Error(eventsError.message);
      }
      const latest = new Map<string, string>();
      for (const event of events) {
        if (!latest.has(event.user_id)) {
          latest.set(event.user_id, event.event_type);
        }
      }
      return data.map((request) => ({
        user_id: request.user_id,
        email: request.email,
        student_name: request.student_name,
        roll_number: request.roll_number,
        requested_at: request.requested_at,
        attempt_number: request.attempt_number,
        reason: latest.get(request.user_id) ?? null,
      }));
    },
  });
  const connectionRequests = (requests.data ?? []).filter((request) => request.reason !== null && CONNECTION_EVENTS.has(request.reason));
  const approveConnectionLost = useMutation({
    mutationFn: async (userIds: Array<string>) => {
      const results = await Promise.all(userIds.map(async (userId) => {
        const { error } = await supabase.rpc("review_quiz_retake", { _quiz_id: quizId, _user_id: userId, _approve: true });
        return error === null;
      }));
      return { approved: results.filter(Boolean).length, total: userIds.length };
    },
    onSuccess: ({ approved, total }) => {
      if (approved === total) {
        toast.success(`${approved} connection-lost retakes approved`);
      } else {
        toast.error(`${approved} of ${total} approved. Refresh and try the rest again.`);
      }
      void queryClient.invalidateQueries({ queryKey: ["retake-requests", quizId] });
    },
    onError: (error) => { toast.error(error.message); },
  });
  const review = useMutation({
    mutationFn: async ({ userId, approve }: { userId: string; approve: boolean }) => {
      const { error } = await supabase.rpc("review_quiz_retake", {
        _quiz_id: quizId, _user_id: userId, _approve: approve,
      });
      if (error !== null) {
        throw new Error(error.message);
      }
    },
    onSuccess: () => {
      toast.success("Retake request reviewed");
      void queryClient.invalidateQueries({ queryKey: ["retake-requests", quizId] });
    },
    onError: (error) => { toast.error(error.message); },
  });

  return (
    <section className="space-y-3 border-b border-border pb-4" aria-label="Retake requests">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-xl font-semibold">Retake requests {requests.data !== undefined && requests.data.length > 0 ? `(${requests.data.length})` : ""}</h3>
        {connectionRequests.length > 1 ? (
          <Button size="sm" variant="secondary" disabled={approveConnectionLost.isPending || review.isPending} onClick={() => {
            approveConnectionLost.mutate(connectionRequests.map((request) => request.user_id));
          }}>
            <CheckCheck className="size-4" /> Approve all connection-lost ({connectionRequests.length})
          </Button>
        ) : null}
      </div>
      {requests.isError ? <p className="text-destructive">Could not load requests.</p> : requests.isPending ? <p className="text-muted-foreground">Loading requests...</p> : requests.data.length === 0 ? <p className="text-sm text-muted-foreground">No pending retake requests.</p> : (
        <ul className="divide-y divide-border">
          {requests.data.map((request) => (
            <li key={request.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 flex-1 break-words">
                <p className="font-medium">{request.student_name} · {request.roll_number}</p>
                <p className="break-all text-xs text-muted-foreground">{request.email}</p>
                <p className="text-xs text-muted-foreground">Interrupted attempt {request.attempt_number} · {request.requested_at === null ? "" : new Date(request.requested_at).toLocaleString()}</p>
                {request.reason === null ? null : <p className="text-xs font-medium">Reason: {focusEventLabel(request.reason)}</p>}
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" disabled={review.isPending} onClick={() => { review.mutate({ userId: request.user_id, approve: true }); }}><Check className="size-4" /> Approve</Button>
                <Button variant="outline" size="sm" disabled={review.isPending} onClick={() => { review.mutate({ userId: request.user_id, approve: false }); }}><X className="size-4" /> Reject</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}