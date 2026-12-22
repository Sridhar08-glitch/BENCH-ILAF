// The kitchen board's new-order sound: a short beep made with the browser's own audio (no sound file), and the mute switch the
// owner chose, remembered in this browser. Storage and audio can both be unavailable (private window, blocked sound): nothing throws.
const KEY = "bench:kitchen-muted";

export function readMuted(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function saveMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(KEY, muted ? "1" : "0");
  } catch {
    /* the choice just is not remembered */
  }
}

let context: AudioContext | null = null;

/** Two quick tones. The first call must come from a tap (browsers keep sound off until then), so the mute switch calls it once too. */
export function playChime(): void {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    context = context ?? new Ctor();
    const ctx = context;
    if (ctx.state === "suspended") void ctx.resume();
    [880, 1175].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + i * 0.18;
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.18);
    });
  } catch {
    /* no sound is better than an error */
  }
}
