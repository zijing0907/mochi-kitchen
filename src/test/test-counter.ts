import { newOrder, type CounterOrder } from "@/lib/counter";
import { sendRound } from "@/lib/counter.server";
import {
  authoriseDevice,
  checkDevice,
  choosePin,
  enterPin,
  secretOf,
  startPin,
} from "@/lib/device.server";
import { isWeakPin } from "@/lib/pins.server";
import type { Actor } from "@/lib/staff";

import { atWork, confirmed, db, join, must } from "./people";
import { openBranch, PLACES } from "./test-orders";

// For the database tests of the counter. What was sold and paid stays for good, and so does whoever had to do with
// it, so these tests have branches of their own and only close them afterwards.

export const LATTE = "latte|shot:single|sugar:100";

/** Two branches: a whole team works here, and one cashier there. */
export async function openCounters() {
  const [here, there] = await Promise.all([openBranch(PLACES.counter), openBranch(PLACES.counter)]);
  const [admin, hana, meilin, jiawei, kitchen, elsewhere] = await Promise.all([
    atWork("admin", undefined, "Ada"),
    atWork("manager", here, "Hana"),
    atWork("cashier", here, "Mei Lin"),
    atWork("cashier", here, "Jia Wei"),
    atWork("kitchen", here, "Arif"),
    atWork("cashier", there, "Farid"),
  ]);
  return { here, there, admin, hana, meilin, jiawei, kitchen, elsewhere };
}
export type Counters = Awaited<ReturnType<typeof openCounters>>;
export async function closeCounters({ here, there }: Counters): Promise<void> {
  must(await db().from("branches").update({ active: false }).in("id", [here, there]).select());
}

let count = 0;
export const addTable = async (branch_id: string, active = true) =>
  must(
    await db()
      .from("cafe_tables")
      .insert({
        code: `C-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        table_no: `C${++count}`,
        branch_id,
        active,
      })
      .select("id, code, table_no")
      .single(),
  );
export const order = (
  lines: CounterOrder["lines"],
  over: Partial<CounterOrder> = {},
): CounterOrder => ({ ...newOrder(), lines, ...over });

/** A member with the coupons they were welcomed with. */
export async function member(over: { phone?: string; points?: number } = {}) {
  const person = await confirmed();
  await join(person, person.email, "Jia Hui");
  if (Object.keys(over).length > 0)
    must(await db().from("profiles").update(over).eq("id", person.id).select());
  const coupons = must(
    await db().from("coupons").select("id, amount_off").eq("user_id", person.id),
  );
  const worth = (amount: number) => coupons.find(({ amount_off }) => amount_off === amount)!.id;
  return { ...person, rm5: worth(5), rm10: worth(10), points: await pointsOf(person.id) };
}
export const couponRow = async (id: string) =>
  must(await db().from("coupons").select("used_at, held_for").eq("id", id).single());
export const FREE = { used_at: null, held_for: null };
export const pointsOf = async (id: string) =>
  must(await db().from("profiles").select("points").eq("id", id).single()).points;
export const ordersOf = async (requestId: string) =>
  must(await db().from("orders").select("*").eq("request_id", requestId));

/** Sends a round to the kitchen, and gives back the bill that it is on. */
export async function sendTo(
  by: Actor,
  branchId: string,
  what: CounterOrder,
  to: Parameters<typeof sendRound>[3],
  expected: number,
): Promise<string> {
  const sent = await sendRound(by, branchId, what, to, expected * 100);
  if (sent.result !== "sent") throw new Error(sent.result);
  return sent.billId;
}

const pins = new Set<string>();
/** Nobody has it, and it is not one that is refused for being easy. */
function newPin(): string {
  for (;;) {
    const pin = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1e6).padStart(6, "0");
    if (pins.has(pin) || isWeakPin(pin)) continue;
    pins.add(pin);
    return pin;
  }
}
/** A shared tablet at the counter of a branch, approved by an admin. */
export async function tabletAt(branchId: string, admin: { id: string }) {
  const { answer, cookie } = await authoriseDevice(
    admin.id,
    {
      branchId,
      name: `Test ${crypto.randomUUID().slice(0, 8)}`,
      kind: "counter",
      model: "ipad",
      requestId: crypto.randomUUID(),
    },
    null,
  );
  if (answer.result !== "authorised" || !cookie) throw new Error(answer.result);
  const secret = secretOf(cookie);
  const state = async () => {
    const now = await checkDevice(secret, {
      desk: null,
      idle: null,
      closed: null,
      byItself: false,
      listen: false,
    });
    if (now.status !== "active") throw new Error(now.status);
    return now;
  };
  return {
    id: answer.id,
    state,
    /** Gives somebody who works there a PIN, the way they do it themselves. */
    async givePin(person: { id: string }): Promise<string> {
      const ticket = await startPin(secret, person.id);
      if (ticket.result !== "ready") throw new Error(ticket.result);
      const pin = newPin();
      const saved = await choosePin(secret, { ticket: ticket.ticket, pin, again: pin });
      if (saved !== "saved") throw new Error(saved);
      return pin;
    },
    /** Opens it, and gives back whoever is at it now. */
    async enter(pin: string): Promise<{ userId: string; desk: string }> {
      const answer = await enterPin(secret, pin);
      if (answer.result !== "open") throw new Error(answer.result);
      const { desk } = await state();
      return { userId: desk!.userId, desk: desk!.id };
    },
  };
}
