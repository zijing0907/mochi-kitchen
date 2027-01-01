import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { readHandover } from "@/lib/handover.server";
import { linkBill } from "@/lib/orders.server";
import { PAST_STATUSES, type Wanted } from "@/lib/staff";
import { goesBy, toNumber } from "@/lib/staff-list";
import {
  readBillOf,
  readOpenOrders,
  readOrder,
  readPastOrders,
  readTables,
} from "@/lib/staff-live.server";
import { moveOrder } from "@/lib/staff-orders.server";
import { readTeam, saveStaff } from "@/lib/team.server";

import { atWork, confirmed, db, forget, join, must, newGuest, type Person } from "./people";
import { dineIn, openBranch, pickup, PLACES, removeBranch, type Owner } from "./test-orders";

// Needs a throwaway database: ORDERS_DB_TEST=1 bunx vitest run src/test/staff-overview.integration.test.ts
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const enabled = process.env["ORDERS_DB_TEST"] === "1";
const loose = () => db() as unknown as SupabaseClient;

describe.skipIf(!enabled)("the staff's overview", () => {
  const branches: string[] = [];
  let [here, there] = ["", ""];
  let [admin, cashier, manager, kitchen, elsewhere, mei] = [] as unknown as Person[];
  beforeAll(async () => {
    branches.push(...(await Promise.all([1, 2, 3, 4].map(() => openBranch(PLACES.overview)))));
    [here, there] = branches as [string, string];
    [admin, cashier, manager, kitchen, elsewhere, mei] = await Promise.all([
      atWork("admin"),
      atWork("cashier", here),
      atWork("manager", here),
      atWork("kitchen", here),
      atWork("manager", there),
      confirmed(),
    ]);
    await join(mei!, mei!.email);
  });
  afterAll(async () => {
    // One test's crowd is more than `forget` gets to see at once.
    must(await db().from("orders").delete().eq("branch_id", branches[2]!));
    await forget();
    must(await db().from("cafe_tables").delete().in("branch_id", branches).select("id"));
    for (const id of branches) await removeBranch(id);
  });

  let count = 0;
  const newTable = async (branch_id = here, table_no = `T${++count}`) =>
    must(
      await db()
        .from("cafe_tables")
        .insert({ code: `T-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, table_no, branch_id })
        .select("id, code, table_no")
        .single(),
    );
  /** A round, ordered the way the app does it. */
  const eat = async (
    table: { code: string },
    owner: Owner,
    look: { price?: number; coupon?: string } = {},
  ) => {
    const order = must(await dineIn(owner, undefined, { table: table.code, ...look }));
    return { id: order.id, bill: order.dining_session_id! };
  };
  const row = (over: Record<string, unknown> = {}) => ({
    user_id: mei!.id,
    mode: "pickup",
    pickup_when: "asap",
    order_no: "TEST",
    status: "scheduled",
    payment_status: "paid",
    branch_id: here,
    customer_name: "Mrs Private",
    customer_phone: "+60129998877",
    remarks: "Less ice",
    lines: [{ key: "latte", dishId: "latte", choices: {}, qty: 2, unitPrice: 4321, name: {} }],
    subtotal: 8642,
    total: 8642,
    ...over,
  });
  const order = async (over?: Record<string, unknown>) =>
    (must(await loose().from("orders").insert(row(over)).select("id").single()) as { id: string })
      .id;
  const becomes = async (id: string, status: string) =>
    must(await db().from("orders").update({ status }).eq("id", id).select("id"));
  const pay = async (bill: string) =>
    must(await db().rpc("confirm_dining_payment", { p_session_id: bill }));
  const statusOf = async (id: string) =>
    must(await db().from("orders").select("status").eq("id", id).single()).status;

  const openFor = async (p: Person, branch: string | null) =>
    (await readOpenOrders(p.id, branch))?.orders;
  const ids = (orders: { id: string }[] | undefined) => orders?.map(({ id }) => id);
  const all: Wanted = { show: null, number: null, oldestFirst: false, limit: 50 };
  const tableFor = async (p: Person, branch: string | null, id: string) =>
    (await readTables(p.id, branch))?.find((table) => table.id === id);

  describe("the open orders", () => {
    it("are all there, however many there are", async () => {
      const busy = branches[2]!;
      const states = ["scheduled", "preparing", "ready", "done", "cancelled"];
      const many = Array.from({ length: 1_800 }, (_, i) =>
        row({
          branch_id: busy,
          status: states[i % 5],
          created_at: new Date(Date.now() - i * 1000).toISOString(),
        }),
      );
      must(await loose().from("orders").insert(many).select("id"));
      const open = (await openFor(admin!, busy))!;
      // Three of the five are still to be done, which is more than the database gives at a time.
      expect(open).toHaveLength(1_080);
      expect(new Set(ids(open)).size).toBe(1_080);
      expect(new Set(open.map(({ status }) => status))).toEqual(
        new Set(["scheduled", "preparing", "ready"]),
      );
      const times = open.map(({ placedAt }) => placedAt);
      expect(times).toEqual([...times].sort((a, b) => b - a));
    });

    it("are only those of that branch, for the people who work there", async () => {
      const [one, two] = [await newTable(here, "A01"), await newTable(there, "A01")];
      const mine = [await order(), (await eat(one, { guest: newGuest() })).id];
      const theirs = [
        await order({ branch_id: there }),
        (await eat(two, { guest: newGuest() })).id,
      ];
      for (const p of [cashier, manager, kitchen, admin]) {
        const seen = ids(await openFor(p!, here));
        expect(seen).toEqual(expect.arrayContaining(mine));
        for (const id of theirs) expect(seen).not.toContain(id);
      }
      expect(ids(await openFor(elsewhere!, there))!.sort()).toEqual([...theirs].sort());
      expect(ids(await openFor(admin!, null))).toEqual(
        expect.arrayContaining([...mine, ...theirs]),
      );
      // Both are "A01", and each says where it is.
      const all = (await openFor(admin!, null))!;
      for (const [id, branchId, table] of [
        [mine[1], here, one],
        [theirs[1], there, two],
      ] as const) {
        expect(all.find((o) => o.id === id)).toMatchObject({
          tableNo: "A01",
          branchId,
          tableId: table.id,
        });
      }
      for (const [p, branch] of [
        [cashier, there],
        [kitchen, there],
        [elsewhere, here],
        [mei, here],
        [cashier, null],
        [manager, null],
        [mei, null],
      ] as const) {
        expect(await readOpenOrders(p!.id, branch)).toBeNull();
        expect(await readTables(p!.id, branch)).toBeNull();
        for (const id of [...mine, ...theirs]) {
          expect(await readOrder(p!.id, branch, id)).toBeNull();
          expect(await readBillOf(p!.id, branch, id)).toBeNull();
        }
      }
      // Asking at the own branch for an order of another one gives nothing away either.
      for (const id of theirs) {
        expect(await readOrder(cashier!.id, here, id)).toBeNull();
        expect(await readBillOf(cashier!.id, here, id)).toBeNull();
      }
    });

    it("leave out what is not paid yet, finished or cancelled", async () => {
      const unpaid = await order({ status: "awaiting_payment", payment_status: "pending" });
      const over = [await order({ status: "done" }), await order({ status: "cancelled" })];
      const open = ids(await openFor(cashier!, here));
      for (const id of [unpaid, ...over]) expect(open).not.toContain(id);
      for (const p of [cashier, kitchen, admin]) {
        expect(await readOrder(p!.id, here, unpaid)).toBeNull();
      }
      // What is over can still be looked up at the desk, but the kitchen is done with it.
      for (const id of over) {
        expect(await readOrder(cashier!.id, here, id)).toMatchObject({ id });
        expect(await readOrder(kitchen!.id, here, id)).toBeNull();
      }
    });

    it("say which round of that customer's own visit each is", async () => {
      const table = await newTable();
      const [one, other] = [{ guest: newGuest() }, { guest: newGuest() }];
      const placed = [
        await eat(table, one),
        await eat(table, other),
        await eat(table, one),
        await eat(table, one),
      ];
      const open = (await openFor(kitchen!, here))!;
      const rounds = placed.map(({ id }) => open.find((o) => o.id === id)?.round);
      expect(rounds).toEqual([1, 1, 2, 3]);
    });

    it("reach the kitchen without money or customers", async () => {
      const address = { label: "home", line: "12 Secret Road", building: "", unit: "" };
      const table = await newTable();
      const made = [
        await order(),
        await order({
          mode: "delivery",
          status: "ready",
          remarks: "Gate code 4242",
          delivery_address: { ...address, postcode: "", city: "", state: "" },
          delivery_lat: 3.9,
          delivery_lng: 103.3,
          rider_name: "Azlan Private",
          rider_plate: "SECRET 1",
        }),
        (await eat(table, { member: mei!.id }, { price: 4321 })).id,
      ];
      const secret = /Private|9998877|Secret|SECRET|4242|4321|8642|Mei|"total"|payment/;
      const open = (await openFor(kitchen!, here))!.filter(({ id }) => made.includes(id));
      expect(open).toHaveLength(3);
      expect(JSON.stringify(open)).not.toMatch(secret);
      for (const id of made) {
        const details = await readOrder(kitchen!.id, here, id);
        expect(details).toMatchObject({ id, desk: null, money: null, rider: null });
        expect(JSON.stringify(details)).not.toMatch(secret);
        expect(await readBillOf(kitchen!.id, here, id)).toBeNull();
      }
      expect(await readTables(kitchen!.id, here)).toBeNull();
      // The desk gets all of it.
      expect(await readOrder(cashier!.id, here, made[1]!)).toMatchObject({
        remarks: "Gate code 4242",
        rider: { name: "Azlan Private", plate: "SECRET 1" },
        desk: { customerName: "Mrs Private", address: { line: "12 Secret Road" } },
        money: { subtotal: 8642, total: 8642, prices: { latte: 4321 } },
      });
    });

    it("are gone the moment someone is taken off the branch, with the sign-in they still have", async () => {
      // Not at one of the test's own branches: the history of who worked where can never be removed.
      const klcc = must(await db().from("branches").select("id").eq("code", "klcc").single()).id;
      const leaver = await atWork("cashier", klcc);
      const { id } = await eat({ code: "A02" }, { guest: newGuest() });
      const everything = () =>
        Promise.all([
          readOpenOrders(leaver.id, klcc),
          readPastOrders(leaver.id, klcc, all),
          readOrder(leaver.id, klcc, id),
          readBillOf(leaver.id, klcc, id),
          readTables(leaver.id, klcc),
        ]);
      expect((await everything()).every(Boolean)).toBe(true);
      const { version } = (await readTeam(admin!.id, null))!.members.find(
        ({ userId }) => userId === leaver.id,
      )!;
      const off = { userId: leaver.id, role: "cashier", branchId: klcc, active: false, version };
      await saveStaff(admin!.id, off as Parameters<typeof saveStaff>[1]);
      expect(await everything()).toEqual([null, null, null, null, null]);
      expect(await moveOrder(leaver.id, id, "preparing")).toBe("forbidden");
    });
  });

  describe("the history", () => {
    // A branch of its own, so nothing that another test leaves behind is in it.
    let past = "";
    let own: { id: string; code: string; table_no: string };
    /** By name. Their numbers are of a 30 February, so no real order ever has the same. */
    const made: Record<string, string> = {};
    const named = (orders: { id: string }[] | undefined) =>
      orders?.map(({ id }) => Object.keys(made).find((name) => made[name] === id) ?? id);
    const look = async (over: Partial<Wanted> = {}, p = admin!, branch: string | null = past) => {
      const answer = await readPastOrders(p.id, branch, { ...all, ...over });
      return answer && { names: named(answer.orders)!, more: answer.more, orders: answer.orders };
    };
    const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    beforeAll(async () => {
      past = branches[3]!;
      own = await newTable(past, "TERRACE1");
      const at = (minutes: number, over: Record<string, unknown>) =>
        order({ branch_id: past, status_changed_at: minutesAgo(minutes), ...over });
      const drive = {
        mode: "delivery",
        delivery_address: { label: "home", line: "12 Road", postcode: "", city: "", state: "" },
        delivery_lat: 3.9,
        delivery_lng: 103.3,
      };
      made["collected"] = await at(50, {
        status: "done",
        order_no: "250230-0047",
        pickup_no: "P052",
        pickup_date: "2026-12-30",
      });
      made["refunded"] = await at(40, {
        status: "cancelled",
        order_no: "250230-0152",
        payment_status: "refunded",
      });
      // From before the numbers had the day in front.
      made["old"] = await at(900, { status: "done", order_no: "02300047" });
      made["failed"] = await at(30, {
        ...drive,
        status: "delivery_failed",
        order_no: "250229-0008",
      });
      made["withRider"] = await at(5, { ...drive, status: "on_the_way", order_no: "250230-0060" });
      const guest = { guest: newGuest() };
      const [served, paid] = [await eat(own, guest), await eat(own, { guest: newGuest() })];
      Object.assign(made, { served: served.id, paid: paid.id });
      for (const { id } of [served, paid])
        for (const status of ["ready", "done"]) await becomes(id, status);
      await pay(paid.bill);
      for (const [id, minutes, order_no] of [
        [served.id, 20, "250230-0070"],
        [paid.id, 10, "250230-0071"],
      ] as const)
        must(
          await db()
            .from("orders")
            .update({ status_changed_at: minutesAgo(minutes), order_no })
            .eq("id", id)
            .select("id"),
        );
      // None of these belongs there: still to be done, never paid for, or at another branch.
      await order({ branch_id: past });
      await eat(own, guest);
      await order({ branch_id: past, status: "awaiting_payment", payment_status: "pending" });
      // Another branch may have a table with the same name.
      const far = await eat(await newTable(there, "TERRACE1"), { guest: newGuest() });
      for (const status of ["ready", "done"]) await becomes(far.id, status);
      made["elsewhere"] = await order({
        branch_id: there,
        status: "done",
        order_no: "250230-0048",
      });
    });

    it("has what is over, from tables and counter alike, by when that was", async () => {
      const newest = ["paid", "served", "failed", "refunded", "collected", "old"];
      expect(await look()).toMatchObject({ names: newest, more: false });
      expect((await look({ oldestFirst: true }))!.names).toEqual([...newest].reverse());
      const { orders } = (await look())!;
      expect(orders.map(({ status, tableNo, desk }) => [status, tableNo, desk!.payment])).toEqual([
        ["done", "TERRACE1", "offline"],
        ["done", "TERRACE1", "offline"],
        ["delivery_failed", null, "paid"],
        ["cancelled", null, "refunded"],
        ["done", null, "paid"],
        ["done", null, "paid"],
      ]);
      // Only a table has a bill, and only what was paid there makes it a paid one.
      expect(orders.map(({ desk }) => desk!.billPaid)).toEqual([
        true,
        false,
        null,
        null,
        null,
        null,
      ]);
      expect(Math.abs(orders[0]!.changedAt - (Date.now() - 10 * 60_000))).toBeLessThan(60_000);
    });

    it("has nothing that is still to be done, and leaves nothing out", async () => {
      const open = (await openFor(admin!, past))!;
      expect(open).toHaveLength(2);
      expect(open.filter(({ status }) => PAST_STATUSES.includes(status))).toEqual([]);
      // What a rider has is not over either, and the pickups and deliveries have it.
      const away = (await readHandover(admin!.id, past))!.orders.filter(
        ({ status }) => status === "on_the_way",
      );
      expect(named(away)).toEqual(["withRider"]);
      const statuses = must(await db().from("orders").select("status").eq("branch_id", past)).map(
        ({ status }) => status,
      );
      const known = new Set<string>([
        ...PAST_STATUSES,
        "awaiting_payment",
        "scheduled",
        "on_the_way",
      ]);
      expect(statuses.filter((status) => !known.has(status))).toEqual([]);
    });

    it("comes a part at a time, across tables and counter", async () => {
      expect(await look({ limit: 3 })).toMatchObject({
        names: ["paid", "served", "failed"],
        more: true,
      });
      expect(await look({ limit: 3, oldestFirst: true })).toMatchObject({
        names: ["old", "collected", "refunded"],
        more: true,
      });
      expect((await look({ limit: 6 }))!.more).toBe(false);
    });

    it("can be only one type", async () => {
      expect((await look({ show: "dinein" }))!.names).toEqual(["paid", "served"]);
      expect((await look({ show: "delivery" }))!.names).toEqual(["failed"]);
      expect((await look({ show: "pickup" }))!.names).toEqual(["refunded", "collected", "old"]);
    });

    it.each([
      ["#0047", ["collected"]],
      ["250230-0047", ["collected"]],
      ["pickup p052", ["collected"]],
      // The number of the day, a pickup number, or nothing but part of an order's own.
      ["52", ["refunded", "collected"]],
      ["2502", ["paid", "served", "failed", "refunded", "collected"]],
      ["0230", ["old"]],
      ["table terrace1", ["paid", "served"]],
      ["race", ["paid", "served"]],
      // What stands in the middle of the day, and what could mean something to the database.
      ["5023", []],
      ["P053", []],
      ["%", []],
      ["_", []],
      ["奶茶", []],
      ["x,status.eq.done", []],
    ])("finds %j the same way as the open orders do", async (typed, found) => {
      const number = toNumber(typed)!;
      expect((await look({ number }))!.names).toEqual(found);
      const { orders } = (await look())!;
      expect(named(orders.filter((one) => goesBy(one, number)))).toEqual(found);
    });

    it("is for the desk of that branch only", async () => {
      const [desk, cook] = [cashier!, kitchen!];
      const mine = await order({ status: "done" });
      expect((await look({}, desk, here))!.names).toContain(mine);
      // The kitchen is done with it, and everybody else has nothing to do with it.
      for (const [p, branch] of [
        [cook, here],
        [desk, past],
        [elsewhere!, here],
        [mei!, here],
        [desk, null],
        [manager!, null],
        [mei!, null],
      ] as const)
        expect(await look({}, p, branch)).toBeNull();
      // Not even whether there is something with that number.
      expect(await look({ number: "0047" }, cook, here)).toBeNull();
      expect(await look({ number: "" }, cook, here)).toBeNull();
      expect((await look({ number: "250230-0048" }, desk, here))!.names).toEqual([]);
      expect((await look({ number: "250230-0048" }, admin!, null))!.names).toEqual(["elsewhere"]);
    });
  });

  describe("the tables", () => {
    it("are each there once, with one bill for every customer who still has to pay", async () => {
      const [free, shared, off] = [await newTable(), await newTable(), await newTable()];
      must(await db().from("cafe_tables").update({ active: false }).eq("id", off.id).select("id"));
      const [ann, ben] = [{ guest: newGuest() }, { member: mei!.id }];
      const first = await eat(shared, ann);
      const other = await eat(shared, ben);
      const again = await eat(shared, ann);
      const tables = (await readTables(cashier!.id, here))!;
      expect(tables.filter(({ id }) => id === shared.id)).toEqual([
        {
          id: shared.id,
          no: shared.table_no,
          branchId: here,
          active: true,
          bills: [
            { id: first.bill, guest: true, orders: [first.id, again.id] },
            { id: other.bill, guest: false, orders: [other.id] },
          ],
        },
      ]);
      expect(tables.find(({ id }) => id === free.id)).toMatchObject({ active: true, bills: [] });
      expect(tables.find(({ id }) => id === off.id)).toMatchObject({ active: false, bills: [] });
      expect(tables.every(({ branchId }) => branchId === here)).toBe(true);
      // One of them pays; the table is still the other one's.
      await pay(other.bill);
      expect((await tableFor(cashier!, here, shared.id))!.bills.map(({ id }) => id)).toEqual([
        first.bill,
      ]);
      await pay(first.bill);
      expect((await tableFor(cashier!, here, shared.id))!.bills).toEqual([]);
    });

    it("stay in use when the time to order more is over: that says nothing about paying", async () => {
      const table = await newTable();
      const { id, bill } = await eat(table, { guest: newGuest() });
      await becomes(id, "done");
      const access_expires_at = new Date(Date.now() - 86_400_000).toISOString();
      must(
        await db().from("dining_sessions").update({ access_expires_at }).eq("id", bill).select(),
      );
      expect((await tableFor(manager!, here, table.id))!.bills).toEqual([
        { id: bill, guest: true, orders: [id] },
      ]);
      expect(await readBillOf(manager!.id, here, id)).toMatchObject({ paid: false, total: 30 });
    });

    it("are free again when all that was ordered there is cancelled", async () => {
      const table = await newTable();
      const { id } = await eat(table, { guest: newGuest() });
      await becomes(id, "cancelled");
      expect((await tableFor(cashier!, here, table.id))!.bills).toEqual([]);
    });

    it("have one bill for a guest who signed in and already had one there", async () => {
      const table = await newTable();
      const guest = newGuest();
      const member = await confirmed();
      await join(member, member.email);
      const before = await eat(table, { guest });
      const own = await eat(table, { member: member.id }, { price: 20 });
      expect((await tableFor(cashier!, here, table.id))!.bills).toHaveLength(2);
      const linked = { userId: member.id, guestToken: guest, billId: before.bill };
      expect(await linkBill(linked)).toEqual({ ok: true });
      expect((await tableFor(cashier!, here, table.id))!.bills).toEqual([
        { id: own.bill, guest: false, orders: [before.id, own.id] },
      ]);
      const bill = await readBillOf(cashier!.id, here, before.id);
      expect(bill).toMatchObject({ id: own.bill, guest: false, subtotal: 50, total: 50 });
      expect(ids(bill!.rounds)).toEqual([before.id, own.id]);
    });
  });

  describe("a customer's bill", () => {
    it("has every round of theirs and nothing of anybody else's, with what it comes to now", async () => {
      const table = await newTable();
      const member = await confirmed();
      await join(member, member.email);
      const coupon = must(
        await db()
          .from("coupons")
          .insert({ user_id: member.id, amount_off: 5, min_spend: 30 })
          .select("id")
          .single(),
      ).id;
      const mine = { member: member.id };
      const first = await eat(table, mine, { price: 30, coupon });
      const others = await eat(table, { guest: newGuest() }, { price: 99 });
      const wrong = await eat(table, mine, { price: 12 });
      await becomes(wrong.id, "cancelled");
      expect(await readBillOf(cashier!.id, here, first.id)).toMatchObject({ total: 25 });
      const third = await eat(table, mine, { price: 45 });

      // Whichever of their rounds is open, it is the same bill.
      for (const { id } of [first, wrong, third]) {
        const bill = (await readBillOf(cashier!.id, here, id))!;
        expect(bill).toMatchObject({
          id: first.bill,
          tableNo: table.table_no,
          paid: false,
          guest: false,
          subtotal: 75,
          discount: 5,
          total: 70,
        });
        expect(bill.rounds.map((r) => [r.id, r.status, r.isNew, r.total])).toEqual([
          [first.id, "preparing", true, 25],
          [wrong.id, "cancelled", false, 12],
          [third.id, "preparing", true, 45],
        ]);
      }
      expect(ids((await readBillOf(cashier!.id, here, others.id))!.rounds)).toEqual([others.id]);

      // The round itself only says what that round comes to.
      const round = await readOrder(cashier!.id, here, first.id);
      expect(round).toMatchObject({
        round: 1,
        tableId: table.id,
        desk: { total: 25, billPaid: false, guest: false },
        money: { subtotal: 30, discount: 5, total: 25 },
      });
      await pay(first.bill);
      expect(await readBillOf(cashier!.id, here, third.id)).toMatchObject({
        paid: true,
        total: 70,
      });
      expect((await readOrder(cashier!.id, here, first.id))!.desk!.billPaid).toBe(true);
      expect((await readOrder(cashier!.id, here, others.id))!.desk!.billPaid).toBe(false);
    });

    it("is not there for an order without a table", async () => {
      const id = await order();
      expect(await readBillOf(cashier!.id, here, id)).toBeNull();
      expect((await readOrder(cashier!.id, here, id))!.desk!.billPaid).toBeNull();
    });
  });

  describe("two people at once", () => {
    it("never take an order back a step, and the slower one is told", async () => {
      const table = await newTable();
      const guest = newGuest();
      const rounds: string[] = [];
      for (let turn = 0; turn < 6; turn++) {
        const { id } = await eat(table, { guest });
        rounds.push(id);
        // Nobody is finished with what nobody has started on.
        expect(await moveOrder(cashier!.id, id, "ready")).toBe("changed");
        expect(await moveOrder(kitchen!.id, id, "preparing")).toBe("moved");
        const answers = await Promise.all([
          moveOrder(cashier!.id, id, "ready"),
          moveOrder(kitchen!.id, id, "preparing"),
          moveOrder(kitchen!.id, id, "ready"),
        ]);
        expect(answers).toEqual(["moved", "moved", "moved"]);
      }
      // It can be taken back for five seconds, and then never again this way.
      await vi.waitFor(
        async () => {
          const open = (await openFor(cashier!, here))!;
          for (const id of rounds) expect(open.find((o) => o.id === id)?.status).toBe("ready");
        },
        { timeout: 10_000, interval: 500 },
      );
      for (const id of rounds) {
        expect(await moveOrder(kitchen!.id, id, "preparing")).toBe("changed");
        expect(await statusOf(id)).toBe("ready");
      }
    });

    it("hand a pickup over once, with its points once", async () => {
      const member = await confirmed();
      await join(member, member.email);
      const placed = must(await pickup({ member: member.id }, here));
      const paid = await db().rpc("pay_pickup_order", {
        p_order_id: placed.id,
        p_user_id: member.id,
        p_guest_token: null as unknown as string,
        p_method: "card",
        p_succeed: true,
      });
      expect(paid.error).toBeNull();
      for (const status of ["preparing", "ready"])
        expect(await moveOrder(manager!.id, placed.id, status)).toBe("moved");
      // Nobody collects what can still turn out not to be ready.
      expect(await moveOrder(cashier!.id, placed.id, "done")).toBe("changed");
      await vi.waitFor(
        async () => {
          const open = (await openFor(cashier!, here))!;
          expect(open.find(({ id }) => id === placed.id)?.status).toBe("ready");
        },
        { timeout: 10_000, interval: 500 },
      );
      const answers = await Promise.all(
        [cashier, manager, admin].map((p) => moveOrder(p!.id, placed.id, "done")),
      );
      expect(answers.sort()).toEqual(["changed", "changed", "moved"]);
      expect(await statusOf(placed.id)).toBe("done");
      const earned = must(
        await db()
          .from("points_ledger")
          .select("points")
          .eq("order_id", placed.id)
          .eq("entry_type", "earn"),
      );
      expect(earned).toHaveLength(1);
      expect(ids(await openFor(cashier!, here))).not.toContain(placed.id);
    });
  });
});
