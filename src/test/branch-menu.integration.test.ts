import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { defaultChoices, lineKey } from "@/lib/cart";
import { saveDeliveryOrder } from "@/lib/delivery.server";
import { allDishes } from "@/lib/menu";
import { saveOrder, savePickupOrder } from "@/lib/orders.server";

import { db, forget, must, newGuest } from "./people";
import { openBranch, PLACES, removeBranch, tomorrowNoon } from "./test-orders";

// Needs a throwaway database: ORDERS_DB_TEST=1 bunx vitest run src/test/branch-menu.integration.test.ts
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });
const enabled = process.env["ORDERS_DB_TEST"] === "1";
const [missing, sold] = [allDishes[0]!, allDishes[1]!];
const key = (dish: typeof missing) => lineKey(dish.id, defaultChoices(dish));
const both = { [key(missing)]: 2, [key(sold)]: 2 };

describe.skipIf(!enabled)("a dish that a branch does not sell", () => {
  const table = `M-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  let branch = "";
  beforeAll(async () => {
    branch = await openBranch(PLACES.menu);
    must(
      await db()
        .from("cafe_tables")
        .insert({ code: table, table_no: "A01", branch_id: branch })
        .select(),
    );
    must(
      await db()
        .from("branch_menu_overrides")
        .insert({ branch_id: branch, dish_id: missing.id })
        .select(),
    );
  });
  afterAll(async () => {
    await forget();
    must(await db().from("cafe_tables").delete().eq("code", table).select());
    if (branch) await removeBranch(branch);
  });

  /** The three ways to order, as the app's server places them for a guest. */
  const order = (guest: string, cart: Record<string, number>) => {
    const shared = () => ({
      userId: null,
      guestToken: guest,
      cart,
      couponId: null,
      requestId: crypto.randomUUID(),
    });
    const contact = { name: "Mei", phone: "012-345 6789" };
    const address = {
      line: "2 Test Road",
      building: "",
      unit: "",
      postcode: "",
      city: "",
      state: "",
    };
    const place = {
      ...{ ...contact, ...address, ...PLACES.menu },
      ...{ id: null, label: "home" as const, note: "", isDefault: false },
    };
    const collectAt = tomorrowNoon();
    return Promise.all([
      saveOrder({ ...shared(), table, mode: "dinein", when: "asap" }),
      savePickupOrder({
        ...shared(),
        pickup: { ...contact, branchId: branch, when: "scheduled", collectAt, remarks: "" },
      }),
      saveDeliveryOrder({ ...shared(), delivery: { place, pref: "hand", remarks: "" } }),
    ]);
  };
  const left = async (guest: string) =>
    Promise.all(
      (["orders", "dining_sessions"] as const).map(
        async (from) => must(await db().from(from).select("id").eq("guest_token", guest)).length,
      ),
    );

  it("cannot be ordered at its tables, for pick-up or for delivery, and nothing is left behind", async () => {
    const guest = newGuest();
    const refused = { ok: false, error: "item_unavailable" };
    expect(await order(guest, both)).toEqual([refused, refused, refused]);
    expect(await left(guest)).toEqual([0, 0]);
    const rest = await order(guest, { [key(sold)]: 3 });
    expect(rest.map((r) => r.ok)).toEqual([true, true, true]);
  });

  it("can be ordered every way once the branch sells it, and always at another branch", async () => {
    const there = await saveOrder({
      userId: null,
      guestToken: newGuest(),
      table: "A09",
      cart: both,
      mode: "dinein",
      when: "asap",
      couponId: null,
      requestId: crypto.randomUUID(),
    });
    expect(there.ok).toBe(true);
    must(
      await db()
        .from("branch_menu_overrides")
        .update({ available: true })
        .eq("branch_id", branch)
        .select(),
    );
    expect((await order(newGuest(), both)).map((r) => r.ok)).toEqual([true, true, true]);
  });
});
