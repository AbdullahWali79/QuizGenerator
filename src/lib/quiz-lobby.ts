import { REALTIME_SUBSCRIBE_STATES } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

const QUIZ_STARTED_EVENT = "quiz-started";
const BROADCAST_TIMEOUT_MS = 3000;

export function quizLobbyChannelName(quizId: string): string {
  return `quiz-lobby:${quizId}`;
}

export function broadcastQuizStarted(quizId: string): Promise<void> {
  return new Promise((resolve) => {
    const channel = supabase.channel(quizLobbyChannelName(quizId));
    let settled = false;

    const finish = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      void supabase.removeChannel(channel);
      resolve();
    };

    const timer = setTimeout(finish, BROADCAST_TIMEOUT_MS);

    channel.subscribe((status) => {
      if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
        void channel
          .send({
            type: "broadcast",
            event: QUIZ_STARTED_EVENT,
            payload: { quizId },
          })
          .finally(finish);
      } else if (
        status === REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR ||
        status === REALTIME_SUBSCRIBE_STATES.TIMED_OUT ||
        status === REALTIME_SUBSCRIBE_STATES.CLOSED
      ) {
        finish();
      }
    });
  });
}

export function subscribeToQuizStart(quizId: string, onStart: () => void): () => void {
  const channel = supabase
    .channel(quizLobbyChannelName(quizId))
    .on("broadcast", { event: QUIZ_STARTED_EVENT }, () => {
      onStart();
    })
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
