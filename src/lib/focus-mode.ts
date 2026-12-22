type QuizShortcut = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">;

// Browser-reserved shortcuts may be handled by the OS before the page sees them.
export function isBlockedQuizShortcut(event: QuizShortcut): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return true;
  }
  return (
    event.key === "Escape" ||
    event.key === "PrintScreen" ||
    event.key === "ContextMenu" ||
    /^f(?:[1-9]|1[0-2])$/iu.test(event.key)
  );
}

let alarm: AudioContext | null = null;

export function prepareQuizAlarm(): void {
  if (!("AudioContext" in window)) {
    return;
  }
  try {
    alarm ??= new AudioContext();
    void alarm.resume().catch(() => null);
  } catch {
    alarm = null;
  }
}

export function playQuizAlarm(): void {
  if (alarm === null) {
    return;
  }
  try {
    const oscillator = alarm.createOscillator();
    const gain = alarm.createGain();
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.2, alarm.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, alarm.currentTime + 0.4);
    oscillator.connect(gain);
    gain.connect(alarm.destination);
    oscillator.start();
    oscillator.stop(alarm.currentTime + 0.4);
  } catch {
    // The device may suspend audio when another app takes focus.
  }
}
