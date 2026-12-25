import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "sonner";
import { Maximize, WifiOff } from "lucide-react";
import { AppHeader } from "@/components/quiz/AppHeader";
import { enterQuizFullscreen, QuizFocusMode } from "@/components/quiz/QuizFocusMode";
import type { FocusViolation } from "@/components/quiz/QuizFocusMode";
import { QuizQuestionRunner } from "@/components/quiz/QuizQuestionRunner";
import { QuizWatermark } from "@/components/quiz/QuizWatermark";
import { fetchQuizWatermark } from "@/lib/watermark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getNeon } from "@/integrations/neon/client";
import { questionsSchema, shuffledOrder } from "@/lib/quiz-parse";
import { useMe } from "@/lib/session";
import {
  callRpcWithRetry,
  canBeginQuizSession,
  isBrowserOffline,
  jitteredMs,
  QUIZ_RPC_TIMEOUT_MS,
  quizSessionSchema,
  SERVER_SESSION_GRACE_MS,
  waitForOnline,
} from "@/lib/quiz-session";
import { remainingQuizMs, studentDeadlineMs, submitLockMs } from "@/lib/quiz-deadline";
import type { StudentTiming } from "@/lib/quiz-deadline";
import { clockOffsetMs } from "@/lib/server-clock";
import { buildAttemptPayload } from "@/lib/quiz-justification";
import { clearQuizProgress, loadQuizProgress, progressKey, saveQuizProgress } from "@/lib/quiz-progress";
import { CertificateButton } from "@/components/quiz/CertificateButton";
import { fetchQuizBranding } from "@/lib/admin-controls";
import { fetchQuizExtras } from "@/lib/premium";
import { attemptBreakdown, savedAnswers } from "@/lib/quiz-results";
import { ResultBreakdownGrid } from "@/components/quiz/ResultBreakdownGrid";
import { ResultReviewDownload } from "@/components/quiz/ResultReviewDownload";

export const Route = createFileRoute("/_authenticated/quiz/$quizId")({
  head: () => ({
    meta: [
      { title: "Quiz — Quiz-WCIS" },
      { name: "description", content: "Enter your name and roll number to take a Quiz-WCIS quiz." },
      { property: "og:title", content: "Quiz — Quiz-WCIS" },
      { property: "og:description", content: "Enter your name and roll number to take a Quiz-WCIS quiz." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: QuizPage,
});

const quizSchema = z.object({
  found: z.boolean(),
  title: z.string().optional(),
  status: z.string().optional(),
  file_deleted: z.boolean().optional(),
  duration_minutes: z.number().optional(),
  started_at: z.string().nullable().optional(),
  question_count: z.number().optional(),
  question_seconds: z.number().optional(),
  shuffle_questions: z.boolean().optional(),
  shuffle_options: z.boolean().optional(),
  requires_justification: z.boolean().optional(),
  // docs/sql/0016_quiz_create_options.sql; older databases leave it out.
  min_justification_words: z.number().optional(),
  // docs/sql/0017_min_submit_time.sql: minutes after the quiz start before students may submit.
  min_submit_minutes: z.number().optional(),
  questions: questionsSchema.optional(),
  submitted: z.boolean().optional(),
  score: z.number().nullable().optional(),
  total: z.number().nullable().optional(),
});

function QuizPage(): ReactElement {
  const { quizId } = Route.useParams();
  const me = useMe();
  const queryClient = useQueryClient();
  // The quiz owner's logo, only while their Pro package is open (docs/sql/0021_admin_packages.sql).
  const ownerLogo = useQuery({
    queryKey: ["quiz-logo", quizId],
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<string> => {
      const { data, error } = await getNeon().rpc("quiz_logo", { p_quiz_id: quizId });
      if (error !== null) {
        return "";
      }
      return data ?? "";
    },
  });
  const logo = ownerLogo.data ?? "";
  const ownerWatermark = useQuery({
    queryKey: ["quiz-watermark", quizId],
    staleTime: 10 * 60_000,
    queryFn: () => fetchQuizWatermark(quizId),
  });
  const branding = useQuery({
    queryKey: ["quiz-branding", quizId],
    staleTime: 10 * 60_000,
    queryFn: () => fetchQuizBranding(quizId),
  });
  const studentEmail = me.data?.email ?? "";
  const storageKey = studentEmail === "" ? null : progressKey(quizId, studentEmail);
  const [name, setName] = useState("");
  const [roll, setRoll] = useState("");
  const [ready, setReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [closed, setClosed] = useState(false);
  const sessionToken = useRef<string | null>(null);
  const interrupted = useRef(false);
  const lastHeartbeatAt = useRef(0);
  const [connectionLost, setConnectionLost] = useState(false);
  const [current, setCurrent] = useState(0);
  const [order, setOrder] = useState<Array<number> | null>(null);
  const [optionOrders, setOptionOrders] = useState<Array<Array<number>>>([]);
  const [questionStartedAt, setQuestionStartedAt] = useState<number | null>(null);
  const [questionElapsedMs, setQuestionElapsedMs] = useState<Array<number>>([]);
  const [answers, setAnswers] = useState<Array<number>>([]);
  const [justifications, setJustifications] = useState<Array<string>>([]);
  const [now, setNow] = useState(() => Date.now());
  // Server clock minus this device's clock, so the countdown matches the admin's even on a device whose clock is off.
  const [clockOffset, setClockOffset] = useState(0);
  const syncClock = useCallback((serverNow: string | null | undefined, sentAtMs: number): void => {
    const offset = clockOffsetMs(serverNow, sentAtMs, Date.now());
    if (offset !== null) {
      setClockOffset(offset);
    }
  }, []);
  // Newest timing from the heartbeat, so an admin's "Add time" or "End quiz" reaches a running quiz without a reload.
  const [liveTiming, setLiveTiming] = useState<StudentTiming | null>(null);
  const [quizEndedLive, setQuizEndedLive] = useState(false);
  const submittedRef = useRef(false);
  const pendingReports = useRef<Array<{ event_type: FocusViolation; token: string; question_index: number }>>([]);
  // Original index of the question on screen, so a violation report says which question the student was on.
  const activeQuestion = useRef(0);
  const savingReports = useRef<Promise<void> | null>(null);

  const saveReports = useCallback(async (): Promise<void> => {
    if (savingReports.current !== null) {
      await savingReports.current;
      return;
    }
    const batch = pendingReports.current.slice();
    async function saveBatch(): Promise<void> {
      const results = await Promise.all(batch.map(async (report) => {
        const first = await getNeon().rpc("interrupt_quiz_session", {
          _quiz_id: quizId,
          _token: report.token,
          _event_type: report.event_type,
          _question_index: report.question_index,
        });
        // Before docs/sql/0019 the function has no question argument; the violation is still saved, without it.
        const { error } = first.error !== null && /could not find the function|PGRST202/iu.test(first.error.message)
          ? await getNeon().rpc("interrupt_quiz_session", { _quiz_id: quizId, _token: report.token, _event_type: report.event_type })
          : first;
        return { report, saved: error === null };
      }));
      const saved = new Set(results.filter((result) => result.saved).map((result) => result.report));
      pendingReports.current = pendingReports.current.filter((report) => !saved.has(report));
      if (batch.length > 0) {
        void queryClient.invalidateQueries({ queryKey: ["quiz-session", quizId] });
      }
    }
    savingReports.current = saveBatch();
    try {
      await savingReports.current;
    } finally {
      savingReports.current = null;
    }
  }, [quizId, queryClient]);

  const reportViolation = useCallback((event: FocusViolation): void => {
    if (interrupted.current || sessionToken.current === null) {
      return;
    }
    interrupted.current = true;
    setClosed(true);
    setReady(false);
    pendingReports.current.push({ event_type: event, token: sessionToken.current, question_index: activeQuestion.current });
    void saveReports();
  }, [saveReports]);

  const session = useQuery({
    queryKey: ["quiz-session", quizId],
    enabled: !starting,
    refetchInterval: () => (ready || starting ? false : jitteredMs(8000, 4000)),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async () => {
      const token = sessionToken.current;
      const sentAt = Date.now();
      const { data, error } = token === null
        ? await getNeon().rpc("quiz_session_action", { _quiz_id: quizId, _action: "status" })
        : await getNeon().rpc("quiz_session_action", { _quiz_id: quizId, _action: "status", _token: token });
      if (error !== null) {
        throw new Error(error.message);
      }
      const parsed = quizSessionSchema.parse(data);
      syncClock(parsed.server_now, sentAt);
      return parsed;
    },
  });

  useEffect(() => {
    if (session.data?.name !== undefined && session.data.name !== null) {
      setName(session.data.name);
    }
    if (session.data?.roll !== undefined && session.data.roll !== null) {
      setRoll(session.data.roll);
    }
  }, [session.data?.name, session.data?.roll]);

  const requestRetake = useMutation({
    mutationFn: async () => {
      await saveReports();
      if (pendingReports.current.length > 0) {
        throw new Error("Check your connection. The interruption must be saved before requesting a retake.");
      }
      const { error } = await getNeon().rpc("quiz_session_action", { _quiz_id: quizId, _action: "request" });
      if (error !== null) {
        throw new Error(error.message);
      }
    },
    onSuccess: () => {
      toast.success("Retake request sent to your admin");
      void session.refetch();
    },
    onError: (error) => { toast.error(error.message); },
  });

  // A lost connection never closes the quiz by itself: answers stay on this device and the
  // heartbeat keeps retrying. Only the server decides the session is over (wrong token, or no
  // heartbeat within SERVER_SESSION_GRACE_MS), and only then is the attempt closed.
  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    function schedule(delayMs: number): void {
      if (timerId !== null) {
        clearTimeout(timerId);
      }
      timerId = setTimeout(() => { void beat(); }, delayMs);
    }
    async function beat(): Promise<void> {
      const token = sessionToken.current;
      if (cancelled) {
        return;
      }
      if (!ready || token === null || inFlight) {
        schedule(jitteredMs(11_000, 3000));
        return;
      }
      if (isBrowserOffline()) {
        setConnectionLost(true);
        schedule(jitteredMs(3000, 2000));
        return;
      }
      inFlight = true;
      const sentAt = Date.now();
      const { data, error } = await getNeon()
        .rpc("quiz_session_action", { _quiz_id: quizId, _action: "heartbeat", _token: token })
        .abortSignal(AbortSignal.timeout(QUIZ_RPC_TIMEOUT_MS));
      inFlight = false;
      if (cancelled) {
        return;
      }
      if (error !== null) {
        setConnectionLost(true);
        schedule(jitteredMs(3000, 2000));
        return;
      }
      const heartbeat = quizSessionSchema.safeParse(data).data;
      if (heartbeat?.status !== "active") {
        reportViolation("session_reopened");
        return;
      }
      syncClock(heartbeat.server_now, sentAt);
      if (heartbeat.duration_minutes !== undefined) {
        setLiveTiming({ startedAt: heartbeat.started_at, durationMinutes: heartbeat.duration_minutes });
      }
      if (heartbeat.quiz_status === "ended") {
        setQuizEndedLive(true);
      }
      lastHeartbeatAt.current = Date.now();
      setConnectionLost(false);
      schedule(jitteredMs(11_000, 3000));
    }
    const offline = (): void => { setConnectionLost(true); };
    const online = (): void => { schedule(jitteredMs(200, 800)); };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    lastHeartbeatAt.current = Date.now();
    schedule(jitteredMs(11_000, 3000));
    return () => {
      cancelled = true;
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    };
  }, [ready, quizId, reportViolation, syncClock]);

  useEffect(() => {
    const retry = setInterval(() => { void saveReports(); }, 5000);
    return () => { clearInterval(retry); };
  }, [saveReports]);

  const quiz = useQuery({
    queryKey: ["student-quiz", quizId],
    refetchInterval: (query) => {
      const data = query.state.data;
      if (data?.status === "live" && ready) {
        return false;
      }
      return data?.found === true && data.status === "draft" ? jitteredMs(3000, 2000) : jitteredMs(8000, 4000);
    },
    queryFn: async () => {
      const { data, error } = await getNeon().rpc("student_get_quiz", { _quiz_id: quizId });
      if (error !== null) {
        throw new Error(error.message);
      }
      return quizSchema.parse(data);
    },
  });

  const waitingForStart =
    quiz.data?.found === true &&
    quiz.data.file_deleted !== true &&
    quiz.data.status !== "live";

  // Students in the lobby poll every few seconds (see refetchInterval above),
  // so they enter soon after the admin starts the quiz.
  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && !waitingForStart) {
      void queryClient.invalidateQueries({ queryKey: ["quiz-session", quizId] });
    }
    wasWaiting.current = waitingForStart;
  }, [waitingForStart, quizId, queryClient]);

  const myAttempt = useQuery({
    queryKey: ["my-attempt", quizId],
    enabled: quiz.data?.submitted === true,
    queryFn: async () => {
      const { data: userData } = await getNeon().auth.getUser();
      const userId = userData.user?.id;
      if (userId === undefined) {
        throw new Error("not signed in");
      }
      const { data, error } = await getNeon().from("attempts").select("*")
        .eq("quiz_id", quizId).eq("user_id", userId).maybeSingle();
      if (error !== null) {
        throw new Error(error.message);
      }
      return data === null ? null : attemptBreakdown({ ...data, answers: savedAnswers(data.answers) });
    },
  });

  // Marking rules before the start, and the certificate after submitting.
  const extras = useQuery({
    queryKey: ["quiz-extras", quizId, quiz.data?.submitted === true],
    enabled: quiz.data?.found === true,
    queryFn: () => fetchQuizExtras(quizId),
  });

  const submit = useMutation({
    mutationFn: async () => {
      if (interrupted.current) {
        throw new Error("Quiz closed. Admin approval is required.");
      }
      await saveReports();
      if (interrupted.current) {
        throw new Error("Quiz closed. Admin approval is required.");
      }
      if (pendingReports.current.length > 0) {
        throw new Error("Your focus report could not be saved. Check your connection and try submitting again.");
      }
      const count = quiz.data?.questions?.length ?? quiz.data?.question_count ?? 0;
      const payload = buildAttemptPayload(
        answers,
        justifications,
        quiz.data?.requires_justification === true,
        count,
        quiz.data?.min_justification_words ?? 0,
      );
      await waitForOnline(SERVER_SESSION_GRACE_MS);
      if (isBrowserOffline()) {
        throw new Error("No internet connection. Your answers are saved on this device — keep this tab open and they will be submitted when the connection returns.");
      }
      const token = sessionToken.current;
      if (token !== null) {
        // Refreshes the server's last-seen time so a recent connection gap does not reject the submission.
        const beat = await callRpcWithRetry(
          () => getNeon().rpc("quiz_session_action", { _quiz_id: quizId, _action: "heartbeat", _token: token })
            .abortSignal(AbortSignal.timeout(QUIZ_RPC_TIMEOUT_MS)),
          500, 1, 4,
        );
        if (quizSessionSchema.safeParse(beat).data?.status !== "active") {
          throw new Error("Quiz closed. Admin approval is required.");
        }
      }
      return callRpcWithRetry(() =>
        getNeon().rpc("submit_attempt", {
          _quiz_id: quizId,
          _name: name,
          _roll: roll,
          _answers: payload,
        }),
      500, 1, 5);
    },
    onSuccess: () => {
      setConfirmSubmit(false);
      if (storageKey !== null) {
        clearQuizProgress(storageKey);
      }
      toast.success("Quiz submitted successfully");
      void queryClient.invalidateQueries({ queryKey: ["student-quiz", quizId] });
      void queryClient.invalidateQueries({ queryKey: ["my-attempt", quizId] });
    },
    onError: (e) => {
      submittedRef.current = false;
      toast.error(e.message);
    },
  });

  // Saved progress outlives the tab, so drop it once the server has the submission.
  useEffect(() => {
    if (quiz.data?.submitted === true && storageKey !== null) {
      clearQuizProgress(storageKey);
    }
  }, [quiz.data?.submitted, storageKey]);

  // When a submission failed because of the network, send it again as soon as the internet returns.
  useEffect(() => {
    const retry = (): void => {
      if (submit.isError && !submittedRef.current && !interrupted.current) {
        submittedRef.current = true;
        submit.mutate();
      }
    };
    window.addEventListener("online", retry);
    return () => { window.removeEventListener("online", retry); };
  }, [submit]);

  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(t);
    };
  }, []);

  const q = quiz.data;
  const endsAt = ready
    ? studentDeadlineMs(liveTiming ?? { startedAt: q?.started_at, durationMinutes: q?.duration_minutes })
    : null;
  const remaining = remainingQuizMs(endsAt, now + clockOffset, quizEndedLive && ready);
  // Submit stays locked until min_submit_minutes after the shared quiz start (never past the deadline).
  const submitLock = ready
    ? submitLockMs(
      liveTiming ?? { startedAt: q?.started_at, durationMinutes: q?.duration_minutes },
      q?.min_submit_minutes ?? 0,
      now + clockOffset,
      quizEndedLive || remaining === 0,
    )
    : 0;
  const questions = q?.questions ?? [];
  const taking = ready && !closed && q?.status === "live" && q.submitted !== true && questions.length > 0;
  const focusActive = ready && !closed && q?.found === true && q.file_deleted !== true &&
    q.submitted !== true && q.status !== "ended" && remaining !== 0 && !submit.isSuccess;

  // Keep answers, reasons, position, shuffle order and per-question elapsed time in localStorage (survives power cuts and browser crashes).
  useEffect(() => {
    if (!taking || storageKey === null || order === null || submit.isSuccess) {
      return;
    }
    saveQuizProgress(storageKey, questions, {
      current,
      answers,
      justifications,
      order,
      optionOrders,
      elapsedMs: questionElapsedMs,
    });
  }, [taking, storageKey, questions, current, answers, justifications, order, optionOrders, questionElapsedMs, submit.isSuccess]);

  // Autosave the current answers to the server (docs/sql/0020), so a power cut, a closed browser or a restricted
  // key still leaves a result built from what was solved when the time ends. Failures are ignored: submit and the
  // device's own saved progress still work, and the next tick tries again.
  const draftPayload = useRef<{ key: string; value: ReturnType<typeof buildAttemptPayload> } | null>(null);
  const draftSaved = useRef<string | null>(null);
  useEffect(() => {
    if (!taking || submit.isSuccess) {
      return;
    }
    const value = buildAttemptPayload(
      answers, justifications, q?.requires_justification === true,
      q?.questions?.length ?? q?.question_count ?? 0, q?.min_justification_words ?? 0,
    );
    draftPayload.current = { key: JSON.stringify(value), value };
  }, [taking, answers, justifications, q?.requires_justification, q?.questions?.length, q?.question_count, q?.min_justification_words, submit.isSuccess]);
  const saveDraft = useCallback(async (): Promise<void> => {
    const draft = draftPayload.current;
    const token = sessionToken.current;
    if (draft === null || token === null || draft.key === draftSaved.current || isBrowserOffline()) {
      return;
    }
    const { error } = await getNeon().rpc("save_attempt_draft", { _quiz_id: quizId, _token: token, _payload: draft.value });
    if (error === null) {
      draftSaved.current = draft.key;
    }
  }, [quizId]);
  useEffect(() => {
    const timer = taking ? setInterval(() => { void saveDraft(); }, jitteredMs(10_000, 4000)) : null;
    // Also when the quiz closes (a restricted key, a lost focus): the last answers are sent before the session is gone.
    return () => {
      if (timer !== null) {
        clearInterval(timer);
        void saveDraft();
      }
    };
  }, [taking, saveDraft]);

  useEffect(() => {
    if (taking && remaining === 0 && !submittedRef.current && !submit.isPending && !submit.isError) {
      submittedRef.current = true;
      submit.mutate();
    }
  }, [taking, remaining, submit]);

  useEffect(() => {
    if (order === null && questions.length > 0 && q !== undefined) {
      const saved = storageKey === null ? null : loadQuizProgress(storageKey, questions);
      if (saved !== null) {
        setAnswers(saved.answers);
        setJustifications(saved.justifications);
        setCurrent(saved.current);
        setOrder(saved.order);
        setOptionOrders(saved.optionOrders);
        setQuestionElapsedMs(saved.elapsedMs ?? []);
        return;
      }
      setOrder(q.shuffle_questions === false ? questions.map((_, i) => i) : shuffledOrder(questions.length));
      setOptionOrders(questions.map((item) =>
        q.shuffle_options === true ? shuffledOrder(item.options.length) : item.options.map((_, i) => i)));
    }
  }, [order, questions, q, storageKey]);

  const pos = Math.min(Math.max(0, current), Math.max(0, questions.length - 1));
  const activeQi = order?.[pos] ?? pos;
  useEffect(() => {
    activeQuestion.current = activeQi;
  }, [activeQi]);
  const questionSeconds = q?.question_seconds ?? 60;
  const hasQuestionTimer = questionSeconds > 0;
  const perQuestionMs = questionSeconds * 1000;
  const baseElapsed = questionElapsedMs[activeQi] ?? 0;
  const activeAlreadyExpired = hasQuestionTimer && baseElapsed >= perQuestionMs;
  const liveElapsed = !hasQuestionTimer || activeAlreadyExpired || questionStartedAt === null
    ? baseElapsed
    : baseElapsed + Math.max(0, now - questionStartedAt);
  const questionRemaining = hasQuestionTimer ? Math.max(0, perQuestionMs - liveElapsed) : 0;
  const expiredQuestions = hasQuestionTimer
    ? questions.map((_, index) => (index === activeQi ? questionRemaining === 0 : (questionElapsedMs[index] ?? 0) >= perQuestionMs))
    : [];

  useEffect(() => {
    if (taking && hasQuestionTimer && questionStartedAt === null) {
      setQuestionStartedAt(Date.now());
    }
  }, [taking, hasQuestionTimer, questionStartedAt]);

  const jumpToQuestion = useCallback((targetPos: number): void => {
    if (targetPos < 0 || targetPos >= questions.length || targetPos === current) {
      return;
    }
    if (hasQuestionTimer) {
      const stamp = Date.now();
      const spent = questionStartedAt === null || activeAlreadyExpired ? 0 : Math.max(0, stamp - questionStartedAt);
      setQuestionElapsedMs((prev) =>
        Array.from({ length: questions.length }, (_, index) => {
          const existing = prev[index] ?? 0;
          return index === activeQi ? Math.min(perQuestionMs, existing + spent) : existing;
        }),
      );
      setQuestionStartedAt(stamp);
    }
    setCurrent(targetPos);
  }, [questions.length, current, hasQuestionTimer, questionStartedAt, activeAlreadyExpired, activeQi, perQuestionMs]);

  useEffect(() => {
    if (!taking || !hasQuestionTimer || activeAlreadyExpired || questionStartedAt === null || questionRemaining > 0) {
      return;
    }
    const nextElapsed = Array.from({ length: questions.length }, (_, index) =>
      index === activeQi ? perQuestionMs : questionElapsedMs[index] ?? 0,
    );
    setQuestionElapsedMs(nextElapsed);
    for (let offset = 1; offset < questions.length; offset += 1) {
      const candidatePos = (pos + offset) % questions.length;
      const candidateQi = order?.[candidatePos] ?? candidatePos;
      if ((nextElapsed[candidateQi] ?? 0) < perQuestionMs) {
        setCurrent(candidatePos);
        setQuestionStartedAt(Date.now());
        return;
      }
    }
    // Every question's time is used up: submit now, or as soon as the minimum time is reached (effect below).
    if (!submittedRef.current && submitLock === 0) {
      submittedRef.current = true;
      submit.mutate();
    }
  }, [
    submitLock,
    taking,
    hasQuestionTimer,
    activeAlreadyExpired,
    questionStartedAt,
    questionRemaining,
    questions.length,
    activeQi,
    perQuestionMs,
    questionElapsedMs,
    pos,
    order,
    submit,
  ]);

  const allQuestionsExpired = hasQuestionTimer && questions.length > 0 && expiredQuestions.every(Boolean);
  useEffect(() => {
    if (taking && allQuestionsExpired && submitLock === 0 && !submittedRef.current && !submit.isPending) {
      submittedRef.current = true;
      submit.mutate();
    }
  }, [taking, allQuestionsExpired, submitLock, submit]);

  async function beginQuiz(): Promise<void> {
    if (session.data === undefined || !canBeginQuizSession(session.data.status) || starting) {
      return;
    }
    setStarting(true);
    try {
      if (!(await enterQuizFullscreen())) {
        return;
      }
      await saveReports();
      if (pendingReports.current.length > 0) {
        throw new Error("Check your connection before starting again.");
      }
      const sentAt = Date.now();
      const startData = await callRpcWithRetry(
        () => getNeon().rpc("quiz_session_action", { _quiz_id: quizId, _action: "begin", _name: name, _roll: roll }),
        350,
      );
      const access = quizSessionSchema.parse(startData);
      if (access.status !== "active" || access.token === undefined || access.token === null) {
        throw new Error("Quiz closed. Request admin approval to take it again.");
      }
      sessionToken.current = access.token;
      interrupted.current = false;
      syncClock(access.server_now, sentAt);
      setLiveTiming(access.duration_minutes === undefined
        ? null
        : { startedAt: access.started_at, durationMinutes: access.duration_minutes });
      setQuizEndedLive(false);
      lastHeartbeatAt.current = Date.now();
      setConnectionLost(false);
      setClosed(false);
      setAnswers([]);
      setJustifications([]);
      setCurrent(0);
      setOrder(null);
      setOptionOrders([]);
      setQuestionStartedAt(null);
      setQuestionElapsedMs([]);
      submittedRef.current = false;
      submit.reset();
      queryClient.setQueryData(["quiz-session", quizId], access);
      const refreshed = await quiz.refetch();
      // A switch during the start request must not silently open the questions.
      if (refreshed.data?.status === "live" && (document.hidden || (document.fullscreenEnabled && document.fullscreenElement === null))) {
        reportViolation("tab_switch");
        return;
      }
      const saved = storageKey === null ? null : loadQuizProgress(storageKey, refreshed.data?.questions ?? []);
      if (saved !== null) {
        setAnswers(saved.answers);
        setJustifications(saved.justifications);
        setCurrent(saved.current);
        setOrder(saved.order);
        setOptionOrders(saved.optionOrders);
        setQuestionElapsedMs(saved.elapsedMs ?? []);
        toast.success("Your previous progress was restored");
      }
      setReady(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start the quiz.");
      if (document.fullscreenElement !== null) {
        void document.exitFullscreen().catch(() => null);
      }
      void session.refetch();
    } finally {
      setStarting(false);
    }
  }

  function body(): ReactElement {
    if (q === undefined) {
      return <p className="text-muted-foreground">Loading...</p>;
    }
    if (!q.found || q.file_deleted === true) {
      return <Notice title="Quiz not available" text="The link is invalid or the quiz has been deleted." />;
    }
    if (q.submitted === true) {
      return (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <h1 className="font-display text-2xl font-semibold">{q.title}</h1>
          <p className="mt-2 text-muted-foreground">Your quiz has been submitted.</p>
          {myAttempt.data === null || myAttempt.data === undefined ? (
            <div className="mt-6 font-display text-5xl font-semibold text-primary">
              {q.score ?? 0} / {q.total ?? 0}
            </div>
          ) : <ResultBreakdownGrid breakdown={myAttempt.data} />}
          {extras.data?.attempt?.certificate === true ? (
            <div className="mt-6">
              <CertificateButton
                quizId={quizId}
                label="Download certificate"
                filename={`${q.title ?? ""}-${extras.data.attempt.roll_number}`}
                certificates={[{
                  student: extras.data.attempt.student_name, roll: extras.data.attempt.roll_number, quiz: q.title ?? "Quiz",
                  marks: extras.data.attempt.marks, maxMarks: extras.data.attempt.max_marks,
                  submittedAt: extras.data.attempt.submitted_at, issuer: extras.data.issuer,
                }]}
              />
            </div>
          ) : null}
          <ResultReviewDownload quizId={quizId} marked={myAttempt.data?.marked} />
        </div>
      );
    }
    if (!ready && session.isError) {
      return <section className="space-y-4 text-center"><Notice title="Cannot check quiz access" text="Check your connection before continuing." /><Button variant="outline" onClick={() => { void session.refetch(); }}>Try again</Button></section>;
    }
    if (!ready && session.data === undefined) {
      return <p className="text-muted-foreground">Checking quiz access...</p>;
    }
    if (!ready && session.data !== undefined && (!canBeginQuizSession(session.data.status) || (closed && session.data.status !== "approved"))) {
      const requested = session.data.status === "requested";
      const disabledReason = session.data.disabled_reason ?? null;
      if (disabledReason !== null) {
        return (
          <section className="space-y-4 py-8 text-center" aria-label="Disabled by admin">
            <h1 className="font-display text-2xl font-semibold">{q.title}</h1>
            <h2 className="text-xl font-semibold">You have been disabled for this quiz</h2>
            <p className="text-muted-foreground">{disabledReason === "absent" ? "Your admin marked you absent. Contact your admin if this is a mistake." : "Your admin disabled you for cheating. Contact your admin if this is a mistake."}</p>
          </section>
        );
      }
      return (
        <section className="space-y-4 py-8 text-center" aria-label="Retake approval required">
          <h1 className="font-display text-2xl font-semibold">{q.title}</h1>
          <h2 className="text-xl font-semibold">{requested ? "Retake request pending" : "Quiz closed"}</h2>
          <p className="text-muted-foreground">{requested ? "Your admin must approve your request before you can start again." : session.data.status === "rejected" ? "Your admin declined the request. You can send a new request." : "This attempt was interrupted. Admin approval is required to take this quiz again."}</p>
          {q.status === "ended" ? <p className="text-muted-foreground">The admin must restart this quiz first.</p> : <Button disabled={requested || requestRetake.isPending || starting} onClick={() => { requestRetake.mutate(); }}>{requestRetake.isPending ? "Sending..." : requested ? "Awaiting admin approval" : "Request retake"}</Button>}
        </section>
      );
    }
    if (!ready) {
      return (
        <form
          className="rounded-xl border border-border bg-card p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() === "" || roll.trim() === "") {
              toast.error("Enter both your name and roll number");
              return;
            }
            void beginQuiz();
          }}
        >
          <h1 className="font-display text-2xl font-semibold">{q.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {q.question_count} questions · {q.duration_minutes} minutes
            {questionSeconds === 0 ? " · Free navigation" : ` · ${questionSeconds}s per question`}
          </p>
          <p className="mt-4 text-sm text-muted-foreground">
            Leaving this quiz, switching apps or tabs, or using restricted shortcuts closes your attempt. Admin approval is required to try again. Fullscreen is used where supported. Sound depends on your device settings.
          </p>
          {(q.min_submit_minutes ?? 0) > 0 ? <p className="mt-3 text-sm font-medium">You can submit this quiz only after {q.min_submit_minutes ?? 0} minutes from its start.</p> : null}
          {(extras.data?.negative_marks ?? 0) > 0 ? <p className="mt-3 text-sm font-medium">Negative marking: each wrong answer takes off {extras.data?.negative_marks ?? 0} marks. Skipped questions lose nothing.</p> : null}
          {q.requires_justification === true ? <p className="mt-3 text-sm font-medium">This quiz requires a reason{(q.min_justification_words ?? 0) > 0 ? ` of at least ${q.min_justification_words ?? 0} words` : ""} for each selected answer. If time runs out without a reason, that answer is counted as unanswered. Reasons do not add extra marks.</p> : null}
          <div className="mt-5 space-y-3">
            <div>
              <Label htmlFor="sn">Your name</Label>
              <Input id="sn" value={name} onChange={(e) => { setName(e.target.value); }} />
            </div>
            <div>
              <Label htmlFor="sr">Roll number</Label>
              <Input id="sr" value={roll} onChange={(e) => { setRoll(e.target.value); }} />
            </div>
          </div>
          {session.data?.status === "approved" ? <p className="mt-4 text-sm font-medium text-primary">Your admin approved your retake. Your timer continues from your first start; it does not restart.</p> : null}
          <Button type="submit" disabled={starting} className="mt-5 w-full"><Maximize className="size-4" /> {starting ? "Starting..." : session.data?.status === "approved" ? "Start approved retake" : "Start quiz"}</Button>
        </form>
      );
    }
    if (q.status === "draft") {
      return <Notice title="Please wait..." text="The admin has not started the quiz yet. Questions will appear here automatically once it starts." />;
    }
    if (q.status === "ended" || remaining === 0) {
      if (submit.isPending) {
        return <Notice title="Submitting your quiz..." text="Time is up. Saving your answers — please keep this tab open." />;
      }
      if (submit.isError && q.status !== "ended") {
        return (
          <section className="space-y-4 text-center">
            <Notice title="Time is up — finish saving your answers" text={`${submit.error.message} Your answers are kept on this device. Keep this tab open; they are sent again automatically when the internet returns, or click below.`} />
            <Button onClick={() => {
              if (!submittedRef.current) {
                submittedRef.current = true;
                submit.mutate();
              }
            }}>
              Retry submitting answers
            </Button>
          </section>
        );
      }
      return <Notice title="Quiz ended" text="The time for this quiz has ended." />;
    }
    const activeOrder = order ?? questions.map((_, index) => index);
    return (
      <>
        {connectionLost ? <ConnectionLostBanner lastSeenAt={lastHeartbeatAt.current} now={now} /> : null}
        <QuizWatermark name={name} roll={roll} email={studentEmail} ownerText={ownerWatermark.data ?? ""} hideStudent={branding.data?.hideStudentWatermark ?? false} />
        {logo === "" ? null : <img src={logo} alt="Logo" className="mx-auto mb-4 h-12 w-auto object-contain" />}
        <QuizQuestionRunner
        title={q.title ?? "Quiz"}
        questions={questions}
        order={activeOrder}
        optionOrders={optionOrders}
        current={current}
        answers={answers}
        justifications={justifications}
        remainingMs={remaining ?? 0}
        questionSeconds={questionSeconds}
        questionRemainingMs={questionRemaining}
        expiredQuestions={expiredQuestions}
        requiresJustification={q.requires_justification === true}
        minJustificationWords={q.min_justification_words ?? 0}
        submitting={submit.isPending}
        submitLockedMs={submitLock}
        allQuestionsExpired={allQuestionsExpired}
        confirmOpen={confirmSubmit}
        onSelectAnswer={(qi, oi) => {
          setAnswers((prev) => {
            const next = Array.from({ length: questions.length }, (_, i) => prev[i] ?? -1);
            next[qi] = oi;
            return next;
          });
        }}
        onChangeJustification={(qi, value) => {
          setJustifications((prev) => Array.from({ length: questions.length }, (_, i) => (i === qi ? value : prev[i] ?? "")));
        }}
        onPrevious={() => { jumpToQuestion(pos - 1); }}
        onNext={() => { jumpToQuestion(pos + 1); }}
        onJumpTo={jumpToQuestion}
        onOpenSubmitConfirm={() => { setConfirmSubmit(true); }}
        onCloseSubmitConfirm={() => { setConfirmSubmit(false); }}
        onConfirmSubmit={() => {
          if (!submittedRef.current && submitLock === 0) {
            submittedRef.current = true;
            submit.mutate();
          }
        }}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen">
      {!focusActive && <AppHeader subtitle="Student" email={me.data?.email ?? ""} logo={logo} hideBrand={branding.isPending || (branding.data?.hideAppBranding ?? false)} />}
      <main className={`mx-auto px-4 py-8 ${focusActive ? "max-w-5xl" : "max-w-2xl"}`}>
        <QuizFocusMode active={focusActive} armed={q?.status === "live"} onViolation={reportViolation} onClose={() => { reportViolation("quiz_closed"); }}>
          {body()}
        </QuizFocusMode>
      </main>
    </div>
  );
}

function Notice({ title, text }: { title: string; text: string }): ReactElement {
  return (
    <div className="rounded-xl border border-border bg-card p-8 text-center">
      <h1 className="font-display text-2xl font-semibold">{title}</h1>
      <p className="mt-2 text-muted-foreground">{text}</p>
    </div>
  );
}

function ConnectionLostBanner({ lastSeenAt, now }: { lastSeenAt: number; now: number }): ReactElement {
  const secondsLeft = Math.max(0, Math.ceil((lastSeenAt + SERVER_SESSION_GRACE_MS - now) / 1000));
  return (
    <div role="alert" className="mb-4 flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
      <WifiOff className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div>
        <p className="font-medium">Internet connection lost — reconnecting…</p>
        <p className="text-muted-foreground">
          Keep answering. Your answers are saved on this device. Do not close or refresh this tab.
          {secondsLeft > 0 ? ` Reconnect within about ${secondsLeft}s to continue without admin approval.` : " If the quiz closes, request a retake — your saved answers will be restored."}
        </p>
      </div>
    </div>
  );
}
