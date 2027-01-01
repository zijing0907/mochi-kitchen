import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Order, Trouble } from "@/lib/order-types";

import { fake, home, klcc, open, settle } from "./app";
import { makeOrder } from "./order-fixture";

const ORDER = "44444444-4444-4444-8444-444444444444";
const at = (time: string) => Date.parse(`2026-06-15T${time}:00+08:00`);

/** RM 77 that were paid for an order that was to be at the door by half past eleven. */
const undelivered = (trouble: Partial<Trouble>, over: Partial<Order> = {}): Order =>
  makeOrder({
    id: ORDER,
    mode: "delivery",
    tableNo: null,
    sessionId: null,
    status: "arrived",
    payment: "paid",
    paymentMethod: "card",
    paidAt: at("11:00"),
    readyAt: at("11:12"),
    branchId: klcc.id,
    lines: [
      {
        key: "toast",
        dishId: "toast",
        choices: {},
        qty: 4,
        unitPrice: 18,
        name: { en: "Honey Milk Toast", zh: "蜂蜜牛奶吐司" },
      },
    ],
    subtotal: 72,
    deliveryFee: 5,
    total: 77,
    delivery: {
      address: home,
      lat: home.lat,
      lng: home.lng,
      km: 1,
      pref: "door",
      etaMinutes: { min: 20, max: 30 },
      etaFrom: at("11:20"),
      etaTo: at("11:30"),
      prepMinutes: 15,
      travelMinutes: 4,
      simulated: true,
      rider: { name: "Hafiz", plate: "WXY 1234" },
      stageAt: at("11:31"),
      trouble: {
        state: "unreached",
        backAt: at("12:08"),
        until: null,
        over: false,
        reason: null,
        ...trouble,
      },
    },
    ...over,
  });
const show = async (order: Order) => {
  fake.guest = { orders: [order], bills: [] };
  await open(`/delivery/${ORDER}`);
  await settle();
};
const text = (testId: string) => screen.queryByTestId(testId)?.textContent ?? null;

beforeEach(() => {
  // The QR code is only drawn where there is a canvas.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

describe("what a customer hears of a delivery that did not reach them", () => {
  it.each([
    ["unreached", /can't reach you/i, /rider/i],
    ["deciding", /not delivered yet/i, /thank you for getting back to us/i],
    ["coming_back", /back to/i, /KLCC.*12:08/],
  ] as const)("while it is %s", async (state, status, says) => {
    await show(undelivered({ state }));
    expect(text("delivery-status")).toMatch(status);
    expect(text("delivery-trouble")).toMatch(says);
    // Nobody is on the way to them, so nothing says so, and nothing can be cancelled any more.
    expect(text("tracker")).toBeNull();
    expect(text("rider-card")).toBeNull();
    expect(text("pickup-qr")).toBeNull();
    expect(screen.queryByRole("button", { name: /cancel/i })).toBeNull();
  });

  it("has the code to collect it with once it is kept at the branch", async () => {
    await show(undelivered({ state: "hold", until: at("13:08") }));
    expect(text("delivery-status")).toBe("Ready for pickup");
    expect(text("delivery-trouble")).toMatch(/KLCC.*13:08/);
    expect(screen.getByTestId("pickup-qr")).toBeInTheDocument();
    expect(text("tracker")).toBeNull();
  });

  it("follows the rider again on the second try", async () => {
    await show(undelivered({ state: "retry", over: true }, { status: "on_the_way" }));
    expect(text("delivery-trouble")).not.toBeNull();
    expect(text("rider-card")).toContain("Hafiz");
    expect(screen.getByTestId("tracker")).toBeInTheDocument();
  });

  it("says how much came back, and that the delivery fee did not", async () => {
    await show(
      undelivered(
        { state: "refund", over: true },
        { status: "delivery_failed", refundedSen: 7200 },
      ),
    );
    expect(text("delivery-payment")).toMatch(/partly refunded/i);
    expect(text("delivery-trouble")).toMatch(/RM 72\.00.*delivery fee/i);
    expect(screen.getByRole("alert")).toBe(screen.getByTestId("delivery-trouble"));
  });

  it("reads the reason when it was closed without a refund", async () => {
    await show(
      undelivered(
        {
          state: "closed",
          over: true,
          reason: { en: "Left at the lobby", zh: "已放在大堂" },
        },
        { status: "delivery_failed" },
      ),
    );
    expect(text("delivery-trouble")).toContain("Left at the lobby");
  });

  it("is not reminded of it once the order arrived after all", async () => {
    await show(
      undelivered({ state: "retry", over: true }, { status: "done", completedAt: at("11:50") }),
    );
    expect(text("delivery-trouble")).toBeNull();
  });
});
