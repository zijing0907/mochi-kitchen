import { describe, expect, it } from "vitest";

import { billRounds, billTotals, currentBill, readSavedDining } from "@/lib/dining";
import { NEW_ORDER_MODES, tableFromScan, toMode, toOnlineMode } from "@/lib/menu";
import type { Bill, Order } from "@/lib/order-types";

import { makeOrder } from "./order-fixture";

const round = (over: Partial<Order>): Order => makeOrder(over);

const bill = (over: Partial<Bill> = {}): Bill => ({
  id: "s1",
  table: "A01",
  paid: false,
  accessExpiresAt: 2000,
  couponUsed: false,
  ...over,
});

describe("ordering modes", () => {
  it("retires Express for new orders but still reads old Express orders", () => {
    expect(NEW_ORDER_MODES).toEqual(["pickup", "delivery", "dinein"]);
    expect(toOnlineMode("express")).toBeNull();
    expect(toMode("express")).toBe("express");
  });

  it("never lets dine-in be picked like an online type", () => {
    expect(toOnlineMode("dinein")).toBeNull();
    expect(toOnlineMode("delivery")).toBe("delivery");
  });
});

describe("reading a table QR code", () => {
  it("takes the table from this app's menu link", () => {
    expect(tableFromScan("https://mochi.example/menu?table=A03")).toBe("A03");
    expect(tableFromScan(" https://mochi.example/menu/?mode=pickup&table=A10 ")).toBe("A10");
  });

  it("refuses anything that is not a table link", () => {
    expect(tableFromScan("A03")).toBeNull();
    expect(tableFromScan("https://mochi.example/orders?table=A03")).toBeNull();
    expect(tableFromScan("https://mochi.example/menu")).toBeNull();
    expect(tableFromScan("https://mochi.example/menu?table=<script>")).toBeNull();
    expect(tableFromScan("javascript:alert(1)")).toBeNull();
  });
});

describe("the table kept on a device", () => {
  it("is used while its time has not run out", () => {
    const dining = { table: "TTDI-A01", tableNo: "A01", branchId: "ttdi", expiresAt: 2000 };
    expect(readSavedDining(JSON.stringify(dining), 1000)).toEqual(dining);
  });

  it("goes on when it was kept before tables had a number of their own", () => {
    const saved = JSON.stringify({ table: "A01", expiresAt: 2000 });
    const read = { table: "A01", tableNo: "A01", branchId: null, expiresAt: 2000 };
    expect(readSavedDining(saved, 1000)).toEqual(read);
  });

  it("is dropped once its time has run out, so an old visit is not continued", () => {
    const saved = JSON.stringify({ table: "A01", expiresAt: 2000 });
    expect(readSavedDining(saved, 2000)).toBeNull();
    expect(readSavedDining(saved, 5000)).toBeNull();
  });

  it("is dropped when it is not a table and a time", () => {
    expect(readSavedDining(null, 0)).toBeNull();
    expect(readSavedDining("A01", 0)).toBeNull();
    expect(readSavedDining(JSON.stringify({ table: "a b", expiresAt: 9 }), 0)).toBeNull();
    expect(readSavedDining(JSON.stringify({ table: "A01" }), 0)).toBeNull();
    expect(readSavedDining('{"table":"A01","tableNo":"<b>","expiresAt":9}', 0)).toBeNull();
  });
});

describe("a personal bill", () => {
  it("adds up every round, with the one coupon taken off", () => {
    const rounds = [
      round({ id: "a", subtotal: 60, discount: 10, total: 50, pointsEarned: 50 }),
      round({ id: "b", subtotal: 24, total: 24, pointsEarned: 24 }),
    ];
    expect(billTotals(rounds)).toEqual({
      subtotal: 84,
      discount: 10,
      total: 74,
      pendingPoints: 74,
    });
  });

  it("counts only points still waiting for payment as pending", () => {
    const rounds = [
      round({ id: "a", total: 30, pointsEarned: 30, pointsPending: false }),
      round({ id: "b", total: 12, pointsEarned: 12 }),
    ];
    expect(billTotals(rounds).pendingPoints).toBe(12);
  });

  it("holds only the rounds of its own dining session, first round first", () => {
    const orders = [
      round({ id: "late", placedAt: 30 }),
      round({ id: "other", sessionId: "s2", placedAt: 20 }),
      round({ id: "pickup", mode: "pickup", sessionId: null, tableNo: null, placedAt: 15 }),
      round({ id: "early", placedAt: 10 }),
    ];
    expect(billRounds(orders, "s1").map((o) => o.id)).toEqual(["early", "late"]);
  });

  it("is the open, unpaid bill at this device's table and no other", () => {
    expect(currentBill([bill()], "A01", 1000)?.id).toBe("s1");
    expect(currentBill([bill()], "A02", 1000)).toBeNull();
    expect(currentBill([bill()], "TTDI-A01", 1000)).toBeNull();
    expect(currentBill([bill()], null, 1000)).toBeNull();
    expect(currentBill([bill({ paid: true })], "A01", 1000)).toBeNull();
    expect(currentBill([bill()], "A01", 2000)).toBeNull();
  });
});
