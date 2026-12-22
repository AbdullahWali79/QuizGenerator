import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { useServerClockOffset } from "@/hooks/use-server-clock";
import { formatClock, quizCountdown } from "@/lib/quiz-deadline";

const SIZE = 56;
const STROKE = 5;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function ringColor(fraction: number): string {
  if (fraction <= 0.1) {
    return "text-destructive";
  }
  return fraction <= 0.25 ? "text-amber-500" : "text-primary";
}

// Live countdown for admins: time left since the quiz was started (added time included), on the
// server's clock. Every student counts down to the same deadline, so they see this same time.
export function QuizCountdownRing({
  quizId,
  startedAt,
  durationMinutes,
}: {
  quizId: string;
  startedAt: string | null;
  durationMinutes: number;
}): ReactElement | null {
  const clockOffset = useServerClockOffset(quizId);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  const countdown = quizCountdown(startedAt, durationMinutes, now + clockOffset);
  if (countdown === null) {
    return null;
  }
  const timeUp = countdown.remainingMs === 0;
  const color = ringColor(countdown.fraction);
  return (
    <div className="flex items-center gap-3" role="timer" aria-live="off">
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="shrink-0 -rotate-90" aria-hidden="true">
        <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" strokeWidth={STROKE} className="stroke-muted" />
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          strokeWidth={STROKE}
          strokeLinecap="round"
          stroke="currentColor"
          className={`${color} transition-[stroke-dashoffset] duration-1000 ease-linear`}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - countdown.fraction)}
        />
      </svg>
      <div className="min-w-0">
        <div className={`font-display text-lg font-semibold tabular-nums ${color}`}>
          {timeUp ? "Time up" : `${formatClock(countdown.remainingMs)} left`}
        </div>
        <div className="text-xs text-muted-foreground">
          {timeUp
            ? "Students still on the quiz are submitting now. Press End quiz to close it."
            : `of ${durationMinutes} min since you started the quiz. Students see this same time.`}
        </div>
      </div>
    </div>
  );
}
