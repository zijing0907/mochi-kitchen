import { describe, expect, it } from "vitest";

import { cancellable, inProgress } from "@/lib/order-types";
import {
  asapCollectAt,
  branchStatus,
  money,
  mytClock,
  mytDay,
  mytTime,
  pickupSlots,
  rm,
  toMyMobile,
  unavailableLines,
  type Branch,
} from "@/lib/pickup";

/** An instant given as Malaysia local time (UTC+8). */
const myt = (day: number, hour: number, minute = 0) => Date.UTC(2026, 11, day, hour - 8, minute);

const branch = (over: Partial<Branch> = {}): Branch => ({
  id: "b1",
  code: "bangsar",
  name: { en: "Mochi's Bangsar", zh: "麻薯 · 孟沙店" },
  address: { en: "Bangsar", zh: "孟沙" },
  lat: 3.131,
  lng: 101.6713,
  opensAt: 8 * 60,
  closesAt: 21 * 60,
  prepMinutes: 15,
  active: true,
  fictional: true,
  unavailable: [],
  ...over,
});

describe("Malaysian Ringgit", () => {
  it("shows existing prices as RM without changing the amount", () => {
    expect(rm(12)).toBe("RM 12.00");
    expect(money(26)).toBe("26.00");
    expect(rm(0)).toBe("RM 0.00");
  });
});

describe("Malaysia time", () => {
  it("puts an instant on its Malaysia date, not the UTC one", () => {
    // 16:30 UTC on the 24th is already 00:30 on the 25th in Kuala Lumpur.
    expect(mytClock(Date.UTC(2026, 11, 24, 16, 30))).toEqual({ date: "2026-12-25", minutes: 30 });
    expect(mytTime(myt(25, 10, 15))).toBe("10:15");
  });

  it("names today and tomorrow by the Malaysia calendar", () => {
    const now = myt(25, 23, 30);
    expect(mytDay(myt(25, 23, 45), now)).toBe("today");
    expect(mytDay(myt(26, 8, 15), now)).toBe("tomorrow");
    expect(mytDay(myt(28, 8, 15), now)).toBe("28/12");
  });
});

describe("branch opening hours", () => {
  it("is open from 8am to 9pm at Bangsar, and closing soon in the last half hour", () => {
    const bangsar = branch();
    expect(branchStatus(bangsar, myt(25, 7, 59))).toBe("closed");
    expect(branchStatus(bangsar, myt(25, 8, 0))).toBe("open");
    expect(branchStatus(bangsar, myt(25, 20, 45))).toBe("closingSoon");
    expect(branchStatus(bangsar, myt(25, 21, 0))).toBe("closed");
  });
});

describe("ASAP pick-up", () => {
  it("is ready after the branch's preparation time", () => {
    expect(asapCollectAt(branch(), myt(25, 10, 0))).toBe(myt(25, 10, 15));
    expect(asapCollectAt(branch({ prepMinutes: 20 }), myt(25, 10, 0))).toBe(myt(25, 10, 20));
  });

  it("is not offered before opening or when the order would be ready after closing", () => {
    expect(asapCollectAt(branch(), myt(25, 7, 30))).toBeNull();
    expect(asapCollectAt(branch(), myt(25, 20, 50))).toBeNull();
    expect(asapCollectAt(branch(), myt(25, 20, 45))).toBe(myt(25, 21, 0));
  });
});

describe("scheduled pick-up slots", () => {
  it("offers quarter hours today and tomorrow, never a past time or one inside the preparation time", () => {
    const now = myt(25, 9, 59);
    const { today, tomorrow } = pickupSlots(branch(), now);
    expect(today[0]).toBe(myt(25, 10, 15));
    expect(today.at(-1)).toBe(myt(25, 21, 0));
    expect(today.every((at) => at >= now + 15 * 60_000)).toBe(true);
    expect(today.every((at) => mytClock(at).minutes % 15 === 0)).toBe(true);
    expect(tomorrow[0]).toBe(myt(26, 8, 15));
    expect(tomorrow.at(-1)).toBe(myt(26, 21, 0));
  });

  it("respects each branch's hours and preparation time", () => {
    // TTDI: 8am to 8pm, 10 minutes. 08:10 is not a quarter hour, so the first slot is 08:15.
    const ttdi = branch({ closesAt: 20 * 60, prepMinutes: 10 });
    const slots = pickupSlots(ttdi, myt(25, 3, 30));
    expect(slots.today[0]).toBe(myt(25, 8, 15));
    expect(slots.today.at(-1)).toBe(myt(25, 20, 0));
    // KLCC: 10am to 10pm, 20 minutes.
    const klcc = branch({ opensAt: 10 * 60, closesAt: 22 * 60, prepMinutes: 20 });
    expect(pickupSlots(klcc, myt(25, 3, 30)).today[0]).toBe(myt(25, 10, 30));
  });

  it("has nothing left today once the branch has closed, but still offers tomorrow", () => {
    const { today, tomorrow } = pickupSlots(branch(), myt(25, 21, 30));
    expect(today).toEqual([]);
    expect(tomorrow[0]).toBe(myt(26, 8, 15));
  });
});

describe("contact number", () => {
  it("accepts Malaysian mobile numbers however they are typed", () => {
    expect(toMyMobile("012-345 6789")).toBe("+60123456789");
    expect(toMyMobile("+60 12 345 6789")).toBe("+60123456789");
    expect(toMyMobile("60111234 5678")).toBe("+601112345678");
  });

  it("refuses landlines and anything that is not a phone number", () => {
    expect(toMyMobile("03-1234 5678")).toBeNull();
    expect(toMyMobile("12345")).toBeNull();
    expect(toMyMobile("")).toBeNull();
  });
});

describe("switching branch", () => {
  it("flags only the cart lines the new branch does not sell", () => {
    const cart = { onigiri: 1, "latte|shot:single|sugar:100": 2, roll: 1 };
    expect(unavailableLines(cart, ["onigiri", "basque"])).toEqual(["onigiri"]);
    expect(unavailableLines(cart, [])).toEqual([]);
  });
});

describe("pick-up order lifecycle", () => {
  it("lets a customer cancel only before preparing starts", () => {
    const can = (status: Parameters<typeof inProgress>[0]) =>
      cancellable({ mode: "pickup", status, payment: "pending" });
    expect(can("awaiting_payment")).toBe(true);
    expect(can("scheduled")).toBe(true);
    expect(can("confirmed")).toBe(true);
    expect(can("preparing")).toBe(false);
    expect(can("ready")).toBe(false);
    expect(can("done")).toBe(false);
    expect(cancellable({ mode: "dinein", status: "preparing", payment: "offline" })).toBe(false);
  });

  it("watches an order only while the kitchen still has work on it", () => {
    expect(inProgress("scheduled")).toBe(true);
    expect(inProgress("ready")).toBe(true);
    expect(inProgress("awaiting_payment")).toBe(false);
    expect(inProgress("done")).toBe(false);
    expect(inProgress("cancelled")).toBe(false);
  });
});
