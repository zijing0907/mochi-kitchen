import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { defaultChoices, lineKey } from "@/lib/cart";
import { allDishes } from "@/lib/menu";
import { savePickupOrder } from "@/lib/orders.server";

import { confirmed, db, forget, join, must } from "./people";
import { PLACES, delivery, openBranch, pickup, removeBranch, tomorrowNoon } from "./test-orders";

// Needs a throwaway database: ORDERS_DB_TEST=1 bunx vitest run src/test/pickup-phone.integration.test.ts
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const enabled = process.env["ORDERS_DB_TEST"] === "1";
const SAVED = "+60123456789";
const OTHER = "+60198765432";
const saved = async (id: string) =>
  must(await db().from("profiles").select("phone").eq("id", id).single()).phone;
/** A member with this number in their profile. */
async function member(phone: string | null) {
  const person = await confirmed();
  await join(person, person.email);
  must(await db().from("profiles").update({ phone }).eq("id", person.id).select());
  return person.id;
}

describe.skipIf(!enabled)("the phone number typed for a pick-up order", () => {
  let branch = "";
  beforeAll(async () => {
    branch = await openBranch(PLACES.phone);
  });
  afterAll(async () => {
    await forget();
    if (branch) await removeBranch(branch);
  });

  it("goes on the order, and a number the member saved stays", async () => {
    const id = await member(SAVED);
    const dish = allDishes[0]!;
    const result = await savePickupOrder({
      userId: id,
      guestToken: null,
      cart: { [lineKey(dish.id, defaultChoices(dish))]: 1 },
      pickup: {
        branchId: branch,
        when: "scheduled",
        collectAt: tomorrowNoon(),
        name: "Office",
        phone: "019-876 5432",
        remarks: "",
      },
      couponId: null,
      requestId: crypto.randomUUID(),
    });
    expect(result.ok && result.order.customerPhone).toBe(OTHER);
    expect(await saved(id)).toBe(SAVED);
  });

  it.each([null, ""])("is saved when the profile has none (%j), and only then", async (none) => {
    const id = await member(none);
    expect(must(await pickup({ member: id }, branch, OTHER)).customer_phone).toBe(OTHER);
    expect(await saved(id)).toBe(OTHER);
    expect(must(await pickup({ member: id }, branch, SAVED)).customer_phone).toBe(SAVED);
    expect(await saved(id)).toBe(OTHER);
  });

  it("is saved from one of two first orders sent together, and each order keeps its own", async () => {
    const id = await member(null);
    const orders = await Promise.all([
      pickup({ member: id }, branch, SAVED),
      pickup({ member: id }, branch, OTHER),
    ]);
    expect(orders.map((o) => must(o).customer_phone)).toEqual([SAVED, OTHER]);
    const first = await saved(id);
    expect([SAVED, OTHER]).toContain(first);
    must(await pickup({ member: id }, branch, first === SAVED ? OTHER : SAVED));
    expect(await saved(id)).toBe(first);
  });

  it("follows the same rule as delivery", async () => {
    const [empty, full] = [await member(null), await member(SAVED)];
    must(await delivery({ member: empty }, PLACES.phone, OTHER));
    must(await delivery({ member: full }, PLACES.phone, OTHER));
    expect([await saved(empty), await saved(full)]).toEqual([OTHER, SAVED]);
  });
});
