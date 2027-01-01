// The staff pages' sounds: two notes of a small bell, made by the browser itself.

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

/** How loud the kitchen display is, which has to be heard over the machines. */
const LOUDNESS = { low: 0.16, medium: 0.5, loud: 1 } as const;
export type Loudness = keyof typeof LOUDNESS;
/** A new order goes down, and what is ready goes up. */
const TUNES = { order: [1046.5, 784], ready: [784, 1046.5] } as const;
type Sound = { loudness?: Loudness; tune?: keyof typeof TUNES };

export function chime({ loudness = "medium", tune = "order" }: Sound = {}): void {
  if (!speaker || !isAwake()) return;
  const start = speaker.currentTime;
  for (const [which, note] of TUNES[tune].entries()) {
    const at = which * 0.22;
    const tone = speaker.createOscillator();
    const volume = speaker.createGain();
    tone.type = "triangle";
    tone.frequency.value = note;
    volume.gain.setValueAtTime(0.0001, start + at);
    volume.gain.exponentialRampToValueAtTime(LOUDNESS[loudness], start + at + 0.015);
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
/** Sounds once for these on this device, also when it has the staff pages open more than once. */
export async function chimeOnce(ids: readonly string[], sound?: Sound): Promise<void> {
  const say = () => {
    const heard = window.localStorage.getItem(HEARD_KEY)?.split(",") ?? [];
    const news = ids.filter((id) => !heard.includes(id));
    if (news.length === 0) return;
    window.localStorage.setItem(HEARD_KEY, [...heard, ...news].slice(-KEPT).join());
    chime(sound);
  };
  // Older browsers cannot take turns, so there two pages could still sound together.
  if ("locks" in navigator) await navigator.locks.request("mochi-staff-chime", say);
  else say();
}
