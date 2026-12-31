// The staff pages' sound for a new order: two notes of a small bell, made by the browser itself.

let speaker: AudioContext | null = null;

export const canChime = (): boolean => typeof window !== "undefined" && "AudioContext" in window;
/** Browsers keep a page quiet until somebody has used it. */
export const isAwake = (): boolean => speaker?.state === "running";

/** Call this from somebody's tap. Says whether the sound can be heard from now on. */
export async function wakeChime(): Promise<boolean> {
  try {
    speaker ??= new AudioContext();
    if (!isAwake()) await speaker.resume();
  } catch (reason) {
    console.error("The sound could not be turned on", reason);
  }
  return isAwake();
}

export function chime(): void {
  if (!speaker || !isAwake()) return;
  const start = speaker.currentTime;
  for (const [note, at] of [
    [1046.5, 0],
    [784, 0.22],
  ] as const) {
    const tone = speaker.createOscillator();
    const volume = speaker.createGain();
    tone.type = "triangle";
    tone.frequency.value = note;
    volume.gain.setValueAtTime(0.0001, start + at);
    volume.gain.exponentialRampToValueAtTime(0.5, start + at + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.7);
    tone.connect(volume).connect(speaker.destination);
    tone.start(start + at);
    tone.stop(start + at + 0.75);
  }
}

const SOUND_KEY = "mochi-staff-sound";
/** Each device remembers whether it should be quiet. */
export const soundWanted = (): boolean => window.localStorage.getItem(SOUND_KEY) !== "off";
export const wantSound = (on: boolean): void =>
  window.localStorage.setItem(SOUND_KEY, on ? "on" : "off");

const HEARD_KEY = "mochi-staff-heard";
const KEPT = 100;
/** Sounds once for these orders on this device, also when it has the staff pages open more than once. */
export async function chimeOnce(orderIds: readonly string[]): Promise<void> {
  const say = () => {
    const heard = window.localStorage.getItem(HEARD_KEY)?.split(",") ?? [];
    const news = orderIds.filter((id) => !heard.includes(id));
    if (news.length === 0) return;
    window.localStorage.setItem(HEARD_KEY, [...heard, ...news].slice(-KEPT).join());
    chime();
  };
  // Older browsers cannot take turns, so there two pages could still sound together.
  if ("locks" in navigator) await navigator.locks.request("mochi-staff-chime", say);
  else say();
}
