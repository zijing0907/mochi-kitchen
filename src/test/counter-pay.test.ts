import { beforeEach, describe, expect, it } from "vitest";

import { billChanges, quickCash, sitting, sumOf, unpaid } from "@/lib/counter-pay";

import { makeBilled, makeCounterBill } from "./counter-data";
import { ago, startOver } from "./staff-data";

beforeEach(startOver);

describe("the bills of a table", () => {
  const at = (id: string, since: number, paidAt: number | null = null) => ({ id, since, paidAt });
  const ids = (bills: { id: string }[]) => bills.map(({ id }) => id).join("");

  it("are numbered by who came first, and those who paid keep their number", () => {
    expect(ids(sitting([at("b", 20), at("a", 10)]))).toBe("ab");
    expect(ids(sitting([at("b", 20), at("a", 10, 30)]))).toBe("ab");
  });

  it("do not include people who had left before the others came", () => {
    expect(ids(sitting([at("a", 10, 15), at("b", 20)]))).toBe("b");
    // One of them was still there, so all three sat together.
    expect(ids(sitting([at("a", 10, 25), at("b", 12, 15), at("c", 20)]))).toBe("abc");
    expect(ids(sitting([]))).toBe("");
  });

  it("add up to what is still to be paid", () => {
    const bills = [
      makeCounterBill(1, [makeBilled({ "latte|shot:single|sugar:100": 1, roll: 1 })]),
      makeCounterBill(2, [makeBilled({ roll: 2 })]),
    ];
    expect(sumOf(bills)).toBe(58);
    expect(sumOf(unpaid([{ ...bills[0]!, paidAt: Date.now() }, bills[1]!]))).toBe(24);
  });
});

describe("what changed on a bill", () => {
  const first = () => makeBilled({ curry: 1 });

  it("is nothing while the rounds are the same", () => {
    const bill = makeCounterBill(1, [first()]);
    // Being cooked and served changes no amount.
    expect(billChanges([bill], [{ ...bill, payment: null }])).toBeNull();
  });

  it("is every round that was added, with its coupon", () => {
    const bill = makeCounterBill(2, [first()]);
    const placedAt = ago(1);
    const round = makeBilled({ toast: 2 }, { less: 5, placedAt });
    const changes = billChanges(
      [bill],
      [makeCounterBill(2, [...bill.orders, round], { id: bill.id })],
    )!;
    expect(changes.addedAt).toBe(placedAt);
    expect(changes.rows.map(({ bill, line, amount }) => [bill, line?.dishId, amount])).toEqual([
      [2, "toast", 36],
      [2, undefined, -5],
    ]);
  });

  it("is also a round that was cancelled", () => {
    const [one, two] = [first(), makeBilled({ toast: 1 }, { less: 3 })];
    const bill = makeCounterBill(1, [one, two]);
    const changes = billChanges([bill], [makeCounterBill(1, [one], { id: bill.id })])!;
    expect(changes.addedAt).toBeNull();
    expect(changes.rows.map(({ amount }) => amount)).toEqual([-18, 3]);
  });
});

it("offers the notes a customer is likely to have", () => {
  expect(quickCash(34_00)).toEqual([40_00, 50_00, 100_00]);
  expect(quickCash(70_00)).toEqual([80_00, 100_00, 150_00]);
  expect(quickCash(100_00)).toEqual([110_00, 150_00, 200_00]);
  expect(quickCash(97_00)).toEqual([100_00, 150_00, 200_00]);
  // All different, and all enough.
  for (let amount = 0; amount <= 300_00; amount += 1_00) {
    const cash = quickCash(amount);
    expect(new Set(cash).size).toBe(3);
    expect(Math.min(...cash)).toBeGreaterThan(amount);
  }
});
