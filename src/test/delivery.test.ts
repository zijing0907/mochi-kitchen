import { describe, expect, it } from "vitest";

import {
  deliveryCharge,
  deliveryQuote,
  deliveryTotals,
  feeForDistance,
  formatAddress,
  pointAlong,
  readSavedPlace,
  readSavedPlaces,
  riderProgress,
  routePoints,
  travelMinutes,
  type DeliveryRules,
} from "@/lib/delivery";
import { cancellable, inProgress } from "@/lib/order-types";
import { distanceKm, type Branch } from "@/lib/pickup";

/** An instant given as Malaysia local time (UTC+8). */
const myt = (day: number, hour: number, minute = 0) => Date.UTC(2026, 11, day, hour - 8, minute);

const rules: DeliveryRules = {
  minOrder: 15,
  freeFrom: 40,
  maxKm: 8,
  roadFactor: 1.3,
  minutesPerKm: 3.5,
  bufferMinutes: 5,
  etaSpreadMinutes: 10,
  tiers: [
    { upToKm: 3, fee: 3 },
    { upToKm: 5, fee: 5 },
    { upToKm: 8, fee: 8 },
  ],
};

const branch = (over: Partial<Branch>): Branch => ({
  id: "bangsar",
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
const bangsar = branch({});
const klcc = branch({
  id: "klcc",
  code: "klcc",
  lat: 3.1579,
  lng: 101.712,
  opensAt: 10 * 60,
  closesAt: 22 * 60,
  prepMinutes: 20,
});
/** A point the given kilometres due north of Bangsar. */
const northOfBangsar = (km: number) => ({ lat: bangsar.lat + km / 111.195, lng: bangsar.lng });

describe("delivery fee by straight-line distance", () => {
  it("charges RM 3 up to 3 km, RM 5 up to 5 km and RM 8 up to 8 km", () => {
    expect(feeForDistance(0.4, rules)).toBe(3);
    expect(feeForDistance(3, rules)).toBe(3);
    expect(feeForDistance(3.01, rules)).toBe(5);
    expect(feeForDistance(5, rules)).toBe(5);
    expect(feeForDistance(5.01, rules)).toBe(8);
    expect(feeForDistance(8, rules)).toBe(8);
  });

  it("does not deliver beyond 8 km", () => {
    expect(feeForDistance(8.01, rules)).toBeNull();
    expect(deliveryQuote(northOfBangsar(9), [bangsar], rules, myt(25, 12))).toEqual({
      ok: false,
      reason: "out_of_range",
    });
  });

  it("follows the rules when they are changed", () => {
    const wider = { ...rules, maxKm: 10, tiers: [...rules.tiers, { upToKm: 10, fee: 12 }] };
    expect(feeForDistance(9, wider)).toBe(12);
  });
});

describe("minimum spend and free delivery", () => {
  it("needs a product subtotal of RM 15", () => {
    expect(deliveryCharge(12, 3, rules).toMinimum).toBe(3);
    expect(deliveryCharge(15, 3, rules).toMinimum).toBe(0);
  });

  it("is free from a product subtotal of RM 40, and says how much is missing below it", () => {
    expect(deliveryCharge(32, 5, rules)).toMatchObject({ fee: 5, free: false, toFree: 8 });
    expect(deliveryCharge(40, 5, rules)).toMatchObject({ fee: 0, free: true, toFree: null });
  });

  it("looks at the subtotal before the coupon: RM 40 of food with RM 10 off still ships free", () => {
    const charge = deliveryCharge(40, 8, rules);
    expect(deliveryTotals(40, 10, charge.fee)).toEqual({ net: 30, total: 30, points: 30 });
  });
});

describe("delivery totals and points", () => {
  it("adds the fee after the coupon and leaves it out of the points", () => {
    // RM 36 of food, RM 5 coupon, RM 5 delivery: pay RM 36, earn 31 points.
    expect(deliveryTotals(36, 5, 5)).toEqual({ net: 31, total: 36, points: 31 });
  });

  it("never goes below zero for the food, and still charges the fee", () => {
    expect(deliveryTotals(15, 20, 3)).toEqual({ net: 0, total: 3, points: 0 });
  });
});

describe("automatic branch", () => {
  const nearBangsar = northOfBangsar(1);

  it("assigns the nearest open branch within range", () => {
    const quote = deliveryQuote(nearBangsar, [klcc, bangsar], rules, myt(25, 12));
    expect(quote.ok && quote.branch.id).toBe("bangsar");
    expect(quote.ok && quote.fee).toBe(3);
  });

  it("passes over a nearer branch that is closed and charges for the branch that delivers", () => {
    // 21:30: Bangsar (closes 21:00) is shut, KLCC (closes 22:00) still makes the order.
    const quote = deliveryQuote(nearBangsar, [bangsar, klcc], rules, myt(25, 21, 30));
    expect(quote.ok && quote.branch.id).toBe("klcc");
    expect(quote.ok && quote.fee).toBe(feeForDistance(distanceKm(nearBangsar, klcc), rules));
  });

  it("offers no delivery when every branch in range is closed", () => {
    expect(deliveryQuote(nearBangsar, [bangsar, klcc], rules, myt(25, 23))).toEqual({
      ok: false,
      reason: "closed",
    });
  });

  it("ignores a branch that is switched off", () => {
    const quote = deliveryQuote(nearBangsar, [branch({ active: false }), klcc], rules, myt(25, 12));
    expect(quote.ok && quote.branch.id).toBe("klcc");
  });
});

describe("estimated arrival", () => {
  it("stretches the straight line by 1.3 for the travel time only", () => {
    // 4 km straight: 4 × 1.3 × 3.5 = 18.2, rounded up to 19 minutes on the road.
    expect(travelMinutes(4, rules)).toBe(19);
    // The fee still uses the straight 4 km (RM 5), not the 5.2 km road estimate (RM 8).
    expect(feeForDistance(4, rules)).toBe(5);
  });

  it("gives a window of preparation + travel + buffer, ten minutes wide", () => {
    const quote = deliveryQuote(northOfBangsar(2), [bangsar], rules, myt(25, 12));
    // 15 min preparation + ceil(2 × 1.3 × 3.5 = 9.1) = 10 on the road + 5 buffer.
    expect(quote.ok && [quote.etaMin, quote.etaMax]).toEqual([30, 40]);
  });
});

describe("simulated rider", () => {
  const start = myt(25, 12);

  it("stays at the branch until the order is on the way", () => {
    expect(riderProgress("rider_assigned", start, 10, start + 60_000)).toBe(0);
    expect(riderProgress("picked_up", start, 10, start + 60_000)).toBe(0);
  });

  it("moves with the time since it left, and is at the door once arrived", () => {
    expect(riderProgress("on_the_way", start, 10, start + 5 * 60_000)).toBe(0.5);
    expect(riderProgress("arrived", start, 10, start)).toBe(1);
    expect(riderProgress("done", start, 10, start)).toBe(1);
  });

  it("never reaches the door early or goes backwards, whatever the clock says", () => {
    expect(riderProgress("on_the_way", start, 10, start + 60 * 60_000)).toBe(0.97);
    expect(riderProgress("on_the_way", start, 10, start - 60 * 60_000)).toBe(0);
  });

  it("draws a route that starts at the branch and ends at the door", () => {
    const door = northOfBangsar(2);
    const route = routePoints(bangsar, door);
    expect(pointAlong(route, 0)).toEqual({ lat: bangsar.lat, lng: bangsar.lng });
    expect(pointAlong(route, 1)).toEqual(door);
  });
});

describe("delivery order lifecycle", () => {
  it("lets a customer cancel only before preparing starts", () => {
    const can = (status: Parameters<typeof inProgress>[0]) =>
      cancellable({ mode: "delivery", status, payment: "paid" });
    expect(cancellable({ mode: "delivery", status: "awaiting_payment", payment: "pending" })).toBe(
      true,
    );
    expect(can("confirmed")).toBe(true);
    expect(can("preparing")).toBe(false);
    expect(can("on_the_way")).toBe(false);
    expect(can("done")).toBe(false);
  });

  it("keeps watching until the order is delivered, cancelled or failed", () => {
    expect(inProgress("rider_assigned")).toBe(true);
    expect(inProgress("arrived")).toBe(true);
    expect(inProgress("done")).toBe(false);
    expect(inProgress("delivery_failed")).toBe(false);
  });
});

describe("addresses", () => {
  const place = {
    id: null,
    label: "home",
    name: "Aina",
    phone: "012-345 6789",
    line: "12, Jalan Telawi 3",
    building: "Menara Mochi",
    unit: "B-12-3",
    postcode: "59100",
    city: "Kuala Lumpur",
    state: "Kuala Lumpur",
    note: "",
    lat: 3.13,
    lng: 101.67,
    isDefault: false,
  };

  it("reads an address on one line, unit first", () => {
    expect(formatAddress({ ...place, label: "home" })).toBe(
      "B-12-3, Menara Mochi, 12, Jalan Telawi 3, 59100 Kuala Lumpur",
    );
  });

  it("drops anything saved in the browser that is not a usable address", () => {
    expect(readSavedPlace(JSON.stringify(place))?.line).toBe("12, Jalan Telawi 3");
    expect(readSavedPlace(JSON.stringify({ ...place, lat: "3.13" }))).toBeNull();
    expect(readSavedPlace("not json")).toBeNull();
    expect(readSavedPlaces(JSON.stringify([place, { line: "x" }]))).toHaveLength(1);
  });
});
