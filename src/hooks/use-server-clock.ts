import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { quizSessionSchema } from "@/lib/quiz-session";
import { clockOffsetMs } from "@/lib/server-clock";

// Server clock minus this device's clock (0 until known), so the admin's countdown shows the same
// time as the students'. The server has one clock, so one reading serves every quiz on the page.
export function useServerClockOffset(quizId: string): number {
  const offset = useQuery({
    queryKey: ["server-clock-offset"],
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const sentAt = Date.now();
      const { data, error } = await supabase.rpc("quiz_session_action", { _quiz_id: quizId, _action: "status" });
      if (error !== null) {
        throw new Error(error.message);
      }
      return clockOffsetMs(quizSessionSchema.safeParse(data).data?.server_now, sentAt, Date.now()) ?? 0;
    },
  });
  return offset.data ?? 0;
}
