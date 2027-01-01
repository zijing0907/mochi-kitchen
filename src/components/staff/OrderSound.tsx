import { Volume2, VolumeX } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  canChime,
  chime,
  chimeOnce,
  isAwake,
  soundWanted,
  wakeChime,
  wantSound,
} from "@/lib/chime";
import { useI18n } from "@/lib/i18n";
import { callOf } from "@/lib/staff";
import { stateOf } from "@/lib/staff-watch";
import { useNews } from "@/lib/use-news";
import { useWatch } from "@/lib/use-watch";
import { cn } from "@/lib/utils";

import { plainButton } from "./styles";

/** "asleep": it is wanted, but the browser stays quiet until somebody has tapped the page. */
type Sound = { state: "on" | "off" | "asleep" | "unsupported"; toggle: () => void };
const SoundContext = createContext<Sound | null>(null);
/** Whether this device makes a sound; null where nobody asked for one. */
export const useSound = (): Sound["state"] | null => useContext(SoundContext)?.state ?? null;

/** Sounds when there is a new order to start on, whichever staff page is open. */
export function OrderSound({ children }: { children: ReactNode }) {
  const { query, watched } = useWatch();
  const [supported] = useState(canChime);
  const [wanted, setWanted] = useState(true);
  useEffect(() => setWanted(soundWanted()), []);
  const [awake, setAwake] = useState(isAwake);

  useEffect(() => {
    if (!supported || !wanted) return;
    const wake = () => void wakeChime().then(setAwake);
    // Anything that is tapped will do, also again after the tablet was put to sleep.
    window.addEventListener("click", wake);
    return () => window.removeEventListener("click", wake);
  }, [supported, wanted]);

  // As for the bell, a booked order is only there once it is time to start on it.
  const there = useMemo(
    () =>
      watched
        ?.filter((one) => stateOf(one) !== "scheduled")
        .map(({ order }) => ({ id: callOf(order), isNew: order.isNew })) ?? null,
    [watched],
  );
  useNews(there, query.dataUpdatedAt, (news) => {
    const fresh = news.filter(({ isNew }) => isNew).map(({ id }) => id);
    if (wanted && awake && fresh.length > 0) void chimeOnce(fresh);
  });

  const state: Sound["state"] = !supported
    ? "unsupported"
    : !wanted
      ? "off"
      : awake
        ? "on"
        : "asleep";
  const toggle = useCallback(() => {
    const on = state !== "on";
    wantSound(on);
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
