import { useCallback } from "react";

import { useI18n, type Key } from "./i18n";
import type { Mode } from "./menu";
import type { Station } from "./kitchen";
import { calledNo } from "./order-types";
import { mytDay, MYT } from "./pickup";
import type { StaffOrder, StaffRole } from "./staff";
import { useDesk } from "./staff-desk";
import type { Pace, Stage } from "./staff-watch";
import { useStore } from "./store";

const ROLES: Record<StaffRole | "staff", Key> = {
  cashier: "roleCashier",
  kitchen: "roleKitchen",
  manager: "roleManager",
  admin: "roleAdmin",
  staff: "roleStaff",
};

/** What a role is called everywhere, e.g. "Kitchen staff". "staff" is from before staff had branches. */
export function useRoleLabel(): (role: StaffRole | "staff") => string {
  const { t } = useI18n();
  return useCallback((role) => t(ROLES[role]), [t]);
}

/** A branch's name without the café's own: "Bangsar". */
export const shortBranch = (name: string): string => name.replace(/^(Mochi's|麻薯( ·)?) /, "");

/** A branch as its own people call it: "Bangsar". null is the whole café. */
export function useBranchLabel(): (branchId: string | null) => string {
  const { t, pick } = useI18n();
  const { branches } = useStore();
  return useCallback(
    (branchId) => {
      if (branchId === null) return t("allBranches");
      const branch = branches.find((b) => b.id === branchId);
      return branch ? shortBranch(pick(branch.name)) : "…";
    },
    [t, pick, branches],
  );
}

/** A day in Malaysia, "18 Jun", or with its year for what stays: "18 Jun 2026". */
export function useDate(withYear = false): (at: number) => string {
  const { lang } = useI18n();
  return useCallback(
    (at) =>
      new Date(at).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-MY", {
        timeZone: MYT,
        day: "numeric",
        month: "short",
        ...(withYear && { year: "numeric" }),
      }),
    [lang, withYear],
  );
}

/** A time as the staff pages' clock shows it: "12:34 PM", in Malaysia. */
export function useClock(): (at: number) => string {
  const { lang } = useI18n();
  return useCallback(
    (at) =>
      new Date(at).toLocaleTimeString(lang === "zh" ? "zh-CN" : "en-US", {
        timeZone: MYT,
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }),
    [lang],
  );
}

/** A day and a time that are written down: "30 Dec 2026, 12:42 PM". */
export function useStamp(): (at: number) => string {
  const { fill } = useI18n();
  const date = useDate(true);
  const clock = useClock();
  return (at) => fill("dateTime", { date: date(at), time: clock(at) });
}

/** The same with its day, unless that is today: "Tomorrow 9:30 AM". */
export function useMoment(): (at: number, now: number) => string {
  const { t } = useI18n();
  const clock = useClock();
  return useCallback(
    (at, now) => {
      const day = mytDay(at, now);
      if (day === "today") return clock(at);
      return `${day === "tomorrow" ? t("tomorrow") : day} ${clock(at)}`;
    },
    [t, clock],
  );
}

/** How long something takes, from its minutes: "8 min", "1 h 5 min", "2 days". */
export function useSpan(): (minutes: number) => string {
  const { t, tn } = useI18n();
  return useCallback(
    (minutes) => {
      if (minutes < 1) return t("underMinute");
      if (minutes >= 24 * 60) return tn("spanDays", Math.floor(minutes / (24 * 60)));
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      return [hours && tn("spanHours", hours), rest && tn("spanMinutes", rest)]
        .filter(Boolean)
        .join(" ");
    },
    [t, tn],
  );
}

const MODES: Record<Mode, Key> = {
  dinein: "modeDinein",
  pickup: "modePickup",
  delivery: "delivery",
  takeaway: "takeaway",
  express: "express",
};
/** What a kind of order is called on the staff pages: "Dine-in". */
export function useModeLabel(): (mode: Mode) => string {
  const { t } = useI18n();
  return useCallback((mode) => t(MODES[mode]), [t]);
}

export const STATION_NAMES: Record<Station, Key> = {
  drinks: "stationDrinks",
  bakery: "stationBakery",
  hot: "stationHot",
};
/** Stations in the middle of a sentence: "drinks, hot food". */
export function useStations(): (stations: readonly Station[]) => string {
  const { t, lang } = useI18n();
  return useCallback(
    (stations) =>
      stations.map((one) => t(STATION_NAMES[one]).toLowerCase()).join(lang === "zh" ? "、" : ", "),
    [t, lang],
  );
}

type Named = Pick<StaffOrder, "mode" | "tableNo" | "pickupNo" | "orderNo" | "branchId">;
/**
 * What an order is called at the branch: "Table A03", "Pickup P052", "Takeaway T012" or "Delivery #0048". Among those of
 * the whole café it also says at which branch, because each may have an A03 and a P052; `short` leaves
 * that out, for where it has a place of its own.
 */
export function useOrderName(short = false): (order: Named) => string {
  const { tn } = useI18n();
  const modeLabel = useModeLabel();
  const branchLabel = useBranchLabel();
  const { branchId: here } = useDesk();
  return useCallback(
    ({ mode, tableNo, pickupNo, orderNo, branchId }) => {
      const name = tableNo
        ? tn("table", tableNo)
        : `${modeLabel(mode)} ${calledNo({ mode, tableNo, pickupNo, orderNo })}`;
      return !short && here === null && branchId ? `${name} · ${branchLabel(branchId)}` : name;
    },
    [tn, modeLabel, branchLabel, here, short],
  );
}

/** How long an order has been like this, and in a list of what needs somebody, why it does. */
const PACES: Record<Stage, readonly [now: Key, why: Key]> = {
  later: ["paceLater", "paceLater"],
  due: ["paceDue", "whyDue"],
  waiting: ["paceWaiting", "paceWaiting"],
  preparing: ["pacePreparing", "pacePreparing"],
  overdue: ["paceOverdue", "whyOverdue"],
  ready: ["paceReady", "paceReady"],
  unserved: ["paceUnserved", "whyUnserved"],
  uncollected: ["paceUncollected", "whyUncollected"],
  undispatched: ["paceUndispatched", "whyUndispatched"],
};
type Paced = { pace: Pace; order: Pick<StaffOrder, "collectAt"> };
/** How an order is doing, in words: "Waiting 8 min" in short, or why it needs somebody. */
export function usePaceText(): (watched: Paced, now: number, why?: boolean) => string {
  const { t, tn } = useI18n();
  const span = useSpan();
  const moment = useMoment();
  return useCallback(
    ({ pace: { stage, minutes, tone, startAt }, order: { collectAt } }, now, why = false) => {
      if (stage === "later") return tn("paceLater", moment(startAt!, now));
      if (stage === "due" && tone === "urgent")
        return tn(why ? "whyLate" : "paceLate", span(minutes));
      if (stage === "due") return why ? tn("whyDue", moment(collectAt!, now)) : t("paceDue");
      return tn(PACES[stage][why ? 1 : 0], span(minutes));
    },
    [t, tn, span, moment],
  );
}
