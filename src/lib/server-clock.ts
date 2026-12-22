// Quiz timers count down with the server's clock, never the device's: a phone or PC whose clock is
// off would otherwise show a different time than the admin, or 0:00 at once and auto-submit.
// quiz_session_action returns server_now (docs/sql/0013_shared_server_timer.sql).

// Round trips slower than this give an offset too uncertain to use.
const MAX_ROUND_TRIP_MS = 5000;

// How far the server clock is ahead of this device (negative when behind), or null when unknown.
export function clockOffsetMs(
  serverNow: string | null | undefined,
  sentAtMs: number,
  receivedAtMs: number,
): number | null {
  if (serverNow === undefined || serverNow === null) {
    return null;
  }
  const serverMs = new Date(serverNow).getTime();
  const roundTrip = receivedAtMs - sentAtMs;
  if (Number.isNaN(serverMs) || roundTrip < 0 || roundTrip > MAX_ROUND_TRIP_MS) {
    return null;
  }
  return Math.round(serverMs - (sentAtMs + roundTrip / 2));
}
