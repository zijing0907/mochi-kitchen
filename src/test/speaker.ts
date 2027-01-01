import { afterEach, beforeEach } from "vitest";

/** One sound of the staff pages is two notes: a new order goes down, and what is ready goes up. */
type Played = { pitch: number; loudness: number };
let played: Played[] = [];
const all: Speaker[] = [];

/** This browser has no loudspeaker, so here is one that writes down what it plays. */
class Speaker {
  state = "suspended";
  currentTime = 0;
  destination = {};
  constructor() {
    all.push(this);
  }
  async resume() {
    this.state = "running";
  }
  createOscillator() {
    const frequency = { value: 0 };
    let volume = { loudest: 0 };
    return {
      type: "",
      frequency,
      connect: (to: { loudest: number }) => (volume = to),
      start: () => void played.push({ pitch: frequency.value, loudness: volume.loudest }),
      stop() {},
    };
  }
  createGain() {
    const own = {
      loudest: 0,
      gain: {
        setValueAtTime() {},
        exponentialRampToValueAtTime: (to: number) =>
          void (own.loudest = Math.max(own.loudest, to)),
      },
      connect: (to: object) => to,
    };
    return own;
  }
}

/** What could be heard so far. */
export const sounds = () =>
  Array.from({ length: played.length / 2 }, (_, at) => {
    const [first, second] = played.slice(at * 2) as [Played, Played];
    return { tune: first.pitch > second.pitch ? "order" : "ready", loudness: first.loudness };
  });

/** Gives the browser a loudspeaker, which is quiet until somebody taps. */
export function withSpeaker(): void {
  beforeEach(() => {
    Object.assign(window, { AudioContext: Speaker });
    played = [];
    for (const speaker of all) speaker.state = "suspended";
  });
  afterEach(() => {
    Reflect.deleteProperty(window, "AudioContext");
  });
}
