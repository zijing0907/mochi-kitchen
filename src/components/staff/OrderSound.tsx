import { Volume2, VolumeX } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { canChime, chime, chimeOnce, isAwake, wakeChime } from "@/lib/chime";
import { useI18n } from "@/lib/i18n";
import { useDesk } from "@/lib/staff-desk";
import { stateOf } from "@/lib/staff-watch";
import { useWatch } from "@/lib/use-watch";
import { cn } from "@/lib/utils";

import { plainButton } from "./styles";

const SOUND_KEY = "mochi-staff-sound";

/** "asleep": it is wanted, but the browser stays quiet until somebody has tapped the page. */
type Sound = { state: "on" | "off" | "asleep" | "unsupported"; toggle: () => void };
const SoundContext = createContext<Sound | null>(null);

/** Sounds when there is a new order to start on, whichever staff page is open. */
export function OrderSound({ children }: { children: ReactNode }) {
  const { branchId, role } = useDesk();
  const { query, watched } = useWatch();
  const { dataUpdatedAt } = query;
  const [supported] = useState(canChime);
  // This device remembers whether it should be quiet.
  const [wanted, setWanted] = useState(true);
  useEffect(() => setWanted(window.localStorage.getItem(SOUND_KEY) !== "off"), []);
  const [awake, setAwake] = useState(isAwake);

  useEffect(() => {
    if (!supported || !wanted) return;
    const wake = () => void wakeChime().then(setAwake);
    // Anything that is tapped will do, also again after the tablet was put to sleep.
    window.addEventListener("click", wake);
    return () => window.removeEventListener("click", wake);
  }, [supported, wanted]);

  const place = `${branchId} ${role}`;
  /** The orders this page has seen there, once it has the first answer from after it was opened. */
  const seen = useRef<{ place: string; since: number; ids: ReadonlySet<string> | null }>(null);
  useEffect(() => {
    if (seen.current?.place !== place) seen.current = { place, since: Date.now(), ids: null };
    const { since, ids } = seen.current;
    if (!watched || dataUpdatedAt < since) return;
    // As for the bell, a booked order is only there once it is time to start on it.
    const there = watched.filter((one) => stateOf(one) !== "scheduled").map(({ order }) => order);
    seen.current.ids = new Set([...(ids ?? []), ...there.map(({ id }) => id)]);
    // What was there already is no news.
    if (!ids || !wanted || !awake) return;
    const news = there.filter(({ id, isNew }) => isNew && !ids.has(id));
    if (news.length > 0) void chimeOnce(news.map(({ id }) => id));
  }, [watched, dataUpdatedAt, place, wanted, awake]);

  const state: Sound["state"] = !supported
    ? "unsupported"
    : !wanted
      ? "off"
      : awake
        ? "on"
        : "asleep";
  const toggle = useCallback(() => {
    const on = state !== "on";
    window.localStorage.setItem(SOUND_KEY, on ? "on" : "off");
    setWanted(on);
    if (on)
      void wakeChime().then((works) => {
        setAwake(works);
        chime();
      });
  }, [state]);
  const sound = useMemo(() => ({ state, toggle }), [state, toggle]);
  return <SoundContext.Provider value={sound}>{children}</SoundContext.Provider>;
}

/** Turns the sound for new orders on and off. Where there is none, there is no button either. `small` shows only its icon. */
export function SoundButton({ small = false, className }: { small?: boolean; className?: string }) {
  const { t } = useI18n();
  const sound = useContext(SoundContext);
  if (!sound || sound.state === "unsupported") return null;
  const { state, toggle } = sound;
  const Icon = state === "on" ? Volume2 : VolumeX;
  const says = t(state === "on" ? "soundOn" : state === "off" ? "soundOff" : "soundTap");
  return (
    <button
      type="button"
      aria-pressed={state === "on"}
      onClick={toggle}
      className={cn(plainButton, small && "size-11.5 px-0", className)}
      {...(small && { "aria-label": says, title: says })}
    >
      <Icon aria-hidden="true" className={small ? "size-5.5" : "size-5"} />
      {!small && says}
    </button>
  );
}
