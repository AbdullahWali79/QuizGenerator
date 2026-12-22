import { describe, expect, it, vi } from "vitest";
import { callRpcWithRetry, canBeginQuizSession, isBrowserOffline, isTransientRpcError, jitteredMs, waitForOnline } from "@/lib/quiz-session";

describe("admin-approved quiz retakes", () => {
  it("allows the first attempt", () => {
    expect(canBeginQuizSession("new")).toBe(true);
  });
  it("does not allow an interrupted student to resume", () => {
    expect(canBeginQuizSession("blocked")).toBe(false);
  });
  it("does not allow a pending request to resume before approval", () => {
    expect(canBeginQuizSession("requested")).toBe(false);
  });
  it("allows a fresh attempt after admin approval", () => {
    expect(canBeginQuizSession("approved")).toBe(true);
  });
  it("does not allow a rejected request to resume", () => {
    expect(canBeginQuizSession("rejected")).toBe(false);
  });
  it("does not allow an active session to reopen in another device", () => {
    expect(canBeginQuizSession("active")).toBe(false);
  });
  it("does not retake completed submissions", () => {
    expect(canBeginQuizSession("completed")).toBe(false);
  });
});

describe("200-student concurrency resilience", () => {
  it("jitters intervals within [baseMs, baseMs + spreadMs)", () => {
    expect(jitteredMs(8000, 4000, () => 0)).toBe(8000);
    expect(jitteredMs(8000, 4000, () => 0.5)).toBe(10_000);
    expect(jitteredMs(8000, 4000, () => 0.9999)).toBe(11_999);
  });

  it("distinguishes transient network/gateway errors from permanent quiz security rules", () => {
    expect(isTransientRpcError("TypeError: Failed to fetch")).toBe(true);
    expect(isTransientRpcError("503 Service Temporarily Unavailable")).toBe(true);
    expect(isTransientRpcError("Too many requests (rate limit exceeded)")).toBe(true);
    expect(isTransientRpcError("already submitted")).toBe(false);
    expect(isTransientRpcError("Quiz closed. Admin approval is required.")).toBe(false);
    expect(isTransientRpcError("Justification required for question 1.")).toBe(false);
  });

  it("retries transient network blips and succeeds without dropping the student action", async () => {
    let calls = 0;
    const result = await callRpcWithRetry(
      () => {
        calls += 1;
        if (calls < 3) {
          return Promise.resolve({ data: null, error: { message: "TypeError: Failed to fetch" } });
        }
        return Promise.resolve({ data: { score: 4, total: 5 }, error: null });
      },
      1,
    );
    expect(calls).toBe(3);
    expect(result).toEqual({ score: 4, total: 5 });
  });

  it("fails immediately without retrying on permanent business or security errors", async () => {
    let calls = 0;
    await expect(
      callRpcWithRetry(
        () => {
          calls += 1;
          return Promise.resolve({ data: null, error: { message: "already submitted" } });
        },
        1,
      ),
    ).rejects.toThrow("already submitted");
    expect(calls).toBe(1);
  });
});

describe("connection loss handling", () => {
  it("treats aborted (timed-out) requests as transient so they are retried", () => {
    expect(isTransientRpcError("AbortError: signal is aborted without reason")).toBe(true);
  });

  it("keeps retrying a submission up to the requested number of attempts", async () => {
    let calls = 0;
    await expect(callRpcWithRetry(() => {
      calls += 1;
      return Promise.resolve({ data: null, error: { message: "TypeError: Failed to fetch" } });
    }, 1, 1, 5)).rejects.toThrow("Failed to fetch");
    expect(calls).toBe(5);
  });

  it("waits for the browser to come back online before continuing", async () => {
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(isBrowserOffline()).toBe(true);
    let resolved = false;
    const waiting = waitForOnline(60_000).then(() => {
      resolved = true;
      return resolved;
    });
    await Promise.resolve();
    expect(resolved).toBe(false);
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    await waiting;
    expect(resolved).toBe(true);
    onLine.mockRestore();
  });
});
