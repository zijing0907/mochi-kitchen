import { z } from "zod";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";

import {
  checkHeld,
  COUNTER_METHODS,
  COUNTER_MODES,
  heldNo,
  maskPhone,
  PAYMENT_STATES,
  toHeldCart,
  totalsOf,
  type CounterInfo,
  type CounterMember,
  type CounterOrder,
  type DeleteHeldResult,
  type HeldCart,
  type HeldOrder,
  type HeldOrders,
  type HoldResult,
  type OpenPayment,
  type ResumeResult,
  type SendResult,
} from "./counter";
import { COUPON_COLUMNS, evaluateMember, pricedRewardLines, toCoupon } from "./membership.server";
import { allDishes } from "./menu";
import { priceCart, type Coupon } from "./pricing";
import type { Actor } from "./staff";
import { by, may } from "./staff-actor.server";
import { openOrdersAt } from "./staff-live.server";

// The cashier's desk: what its pages show, members, rounds for the kitchen and orders on hold. The database
// asks in the same step whether this person may do that at that branch, and refuses what is out of date.

/** The generated types mark every argument as required; the database functions accept null for some. */
export const NONE = null as unknown as string;

type Answer = { data: unknown; error: { message: string } | null };
/** What one of the counter's database functions says; "failed" when there is no telling. */
export function said<T>(what: string, { data, error }: Answer): T | { result: "failed" } {
  if (!error && data) return data as T;
  console.error(`${what} failed`, error?.message);
  return { result: "failed" };
}
/** For how long something that is over is still shown to whoever was busy with it. */
const JUST_NOW = 10 * 60_000;
const justNow = () => new Date(Date.now() - JUST_NOW).toISOString();

export const loaded = <T>(
  what: string,
  { data, error }: { data: T; error: unknown },
): NonNullable<T> => {
  if (!error && data) return data;
  console.error(`${what} failed`, error);
  throw new Error("Could not load the counter");
};

/** Finishes payments whose page was closed, so no bill or coupon stays taken by one that is over. */
export async function settleLeftOvers(branchId: string): Promise<void> {
  const { error } = await supabaseAdmin.rpc("advance_counter_payments_at", {
    p_branch_id: branchId,
  });
  if (error) console.error("advance_counter_payments_at failed", error.message);
}

export async function readUnsold(branchId: string): Promise<string[]> {
  const rows = loaded(
    "Reading what is sold out",
    await supabaseAdmin
      .from("branch_menu_overrides")
      .select("dish_id")
      .eq("branch_id", branchId)
      .eq("available", false),
  );
  return rows.map(({ dish_id }) => dish_id);
}

/** Null for whoever does not take orders there. */
export async function readCounter(actor: Actor, branchId: string): Promise<CounterInfo | null> {
  if (!(await may(actor, branchId, "orders"))) return null;
  await settleLeftOvers(branchId);
  const [unsold, popular, held, running] = await Promise.all([
    readUnsold(branchId),
    supabaseAdmin.rpc("popular_dishes", { p_branch_id: branchId }),
    supabaseAdmin
      .from("held_orders")
      .select("id", { count: "exact", head: true })
      .eq("branch_id", branchId)
      .eq("state", "held"),
    supabaseAdmin
      .from("counter_payments")
      .select("id, method, state, amount_sen, cashier_id, cashier_name, cart_id")
      .eq("branch_id", branchId)
      // Whoever left its page before it was paid for still has the order open.
      .or(
        `state.in.(waiting,checking),and(cart_id.not.is.null,settled_at.gt.${justNow()},state.eq.paid)`,
      )
      .order("created_at")
      .order("id"),
  ]);
  if (held.error) throw new Error("Could not load the counter");
  const me = typeof actor === "string" ? actor : actor.userId;
  return {
    unsold,
    popular: loaded("Reading what sells best", popular),
    held: held.count ?? 0,
    payments: loaded("Reading open payments", running).map((payment): OpenPayment => ({
      id: payment.id,
      method: COUNTER_METHODS.find((known) => known === payment.method) ?? "card",
      state: PAYMENT_STATES.find((known) => known === payment.state) ?? "checking",
      amount: payment.amount_sen,
      cashier: payment.cashier_name,
      mine: payment.cashier_id === me,
      cartId: payment.cart_id,
    })),
  };
}

export const MEMBER_COLUMNS =
  "id, display_name, full_name, phone, member_code, avatar_key, points, membership_tiers(code, name_en, name_zh, points_multiplier)" as const;

type MemberRow = {
  display_name: string | null;
  full_name: string | null;
  avatar_key: string;
  membership_tiers: {
    code: string;
    name_en: string;
    name_zh: string;
    points_multiplier: number;
  };
};
/** What a member is called and looks like at the counter. */
export const toFace = ({ display_name, full_name, avatar_key, membership_tiers }: MemberRow) => ({
  name: display_name ?? full_name,
  avatar: avatar_key,
  tier: {
    code: membership_tiers.code,
    name: { en: membership_tiers.name_en, zh: membership_tiers.name_zh },
    multiplier: Number(membership_tiers.points_multiplier),
  },
});

async function readCoupons(userIds: readonly string[]) {
  return loaded(
    "Reading coupons",
    await supabaseAdmin
      .from("coupons")
      .select(`${COUPON_COLUMNS}, user_id, held_for`)
      .in("user_id", userIds)
      .or("used_at.is.null,held_for.not.is.null")
      .is("voided_at", null)
      .order("min_spend")
      .order("id"),
  );
}

/** Whom the counter may look for: by the phone number they say, by the code on their card, or again by id. */
export type MemberSearch = { phone: string } | { code: string } | { id: string };

/** The members it can be, or null for whoever does not take orders there. Several may have the same phone number. */
export async function findMembers(
  actor: Actor,
  branchId: string,
  search: MemberSearch,
): Promise<CounterMember[] | null> {
  if (!(await may(actor, branchId, "orders"))) return null;
  const read = () => {
    const members = supabaseAdmin.from("profiles").select(MEMBER_COLUMNS).is("erased_at", null);
    const found =
      "phone" in search
        ? members.eq("phone", search.phone)
        : "code" in search
          ? members.eq("member_code", search.code)
          : members.eq("id", search.id);
    return found.order("created_at").order("id").limit(5);
  };
  const ids = loaded("Looking for a member", await read()).map(({ id }) => id);
  if (ids.length === 0) return [];
  // Points that ran out go, and a level or birthday coupon that is due comes, before anyone is told.
  await Promise.all(ids.map(evaluateMember));
  const [members, coupons] = await Promise.all([read(), readCoupons(ids)]);
  const now = Date.now();
  return loaded("Looking for a member", members).map((member) => ({
    id: member.id,
    ...toFace(member),
    phone: maskPhone(member.phone),
    code: member.member_code,
    points: member.points,
    coupons: coupons
      .filter(({ user_id }) => user_id === member.id)
      .map((coupon) => ({ ...toCoupon(coupon), usedAt: null, heldFor: coupon.held_for }))
      .filter(({ expiresAt }) => !expiresAt || Date.parse(expiresAt) > now),
  }));
}

/** An order as the counter's page sends it. */
export type SentOrder = Pick<
  CounterOrder,
  "id" | "lines" | "memberId" | "couponId" | "name" | "note"
>;

/**
 * Sends a round to the kitchen, before it is paid for: for a free table, which starts a bill, or for a bill that
 * is there already. `expected` is what the page showed, in sen.
 */
export async function sendRound(
  actor: Actor,
  branchId: string,
  order: SentOrder,
  to: { tableId: string } | { billId: string },
  expected: number,
): Promise<SendResult> {
  const priced = priceCart(order.lines, allDishes);
  if (!priced || priced.lines.length === 0) return { result: "invalid" };
  return said<SendResult>(
    "staff_send_round",
    await supabaseAdmin.rpc("staff_send_round", {
      ...by(actor),
      p_branch_id: branchId,
      p_request_id: order.id,
      p_table_id: "tableId" in to ? to.tableId : NONE,
      p_session_id: "billId" in to ? to.billId : NONE,
      p_member_id: order.memberId ?? NONE,
      p_lines: pricedRewardLines(priced.lines),
      p_subtotal: priced.subtotal,
      p_coupon_id: order.couponId ?? NONE,
      p_note: order.note,
      p_expected_sen: expected,
    }),
  );
}

const at = z.object({ id: z.string(), tableNo: z.string() });
const heldCart = z.object({
  id: z.string(),
  mode: z.enum(COUNTER_MODES),
  table: at.nullable(),
  bill: at.extend({ guest: z.boolean(), hasCoupon: z.boolean() }).nullable(),
  couponId: z.string().nullable().default(null),
  note: z.string().default(""),
  lines: z.array(z.object({ key: z.string(), qty: z.number(), price: z.number() })),
});

type HeldRow = {
  order: HeldOrder;
  cart: HeldCart;
  memberId: string | null;
  typedName: string;
};

/** The orders on hold there, each checked against today's menu, prices, coupons and tables. */
async function readHeldRows(branchId: string, only?: string): Promise<HeldRow[]> {
  const rows = supabaseAdmin
    .from("held_orders")
    .select("*")
    .eq("branch_id", branchId)
    .or(`state.eq.held,ended_at.gt.${justNow()}`);
  const [held, unsold] = await Promise.all([
    (only ? rows.eq("id", only) : rows).order("held_at").order("id"),
    readUnsold(branchId),
  ]);
  const kept = loaded("Reading orders on hold", held).map((row) => ({
    row,
    cart: heldCart.parse(row.cart) satisfies HeldCart,
  }));

  const some = <T>(ids: (string | null | undefined)[], read: (ids: string[]) => Promise<T[]>) => {
    const known = [...new Set(ids.filter((id): id is string => typeof id === "string"))];
    return known.length > 0 ? read(known) : Promise.resolve([]);
  };
  const seated = kept.some(({ cart }) => cart.table !== null);
  const [open, members, coupons, tables, bills] = await Promise.all([
    seated ? openOrdersAt(branchId, false) : { orders: [] },
    some(
      kept.map(({ row }) => row.user_id),
      async (ids) =>
        loaded(
          "Reading members",
          await supabaseAdmin.from("profiles").select(MEMBER_COLUMNS).in("id", ids),
        ),
    ),
    some(
      kept.map(({ cart }) => cart.couponId),
      async (ids) =>
        loaded(
          "Reading coupons",
          await supabaseAdmin.from("coupons").select(`${COUPON_COLUMNS}, user_id`).in("id", ids),
        ),
    ),
    some(
      kept.map(({ cart }) => cart.table?.id),
      async (ids) =>
        loaded(
          "Reading tables",
          await supabaseAdmin
            .from("cafe_tables")
            .select("id, active, dining_sessions(merged_into, payment_status, orders(status))")
            .in("id", ids)
            .eq("dining_sessions.payment_status", "unpaid"),
        ),
    ),
    some(
      kept.map(({ cart }) => cart.bill?.id),
      async (ids) =>
        loaded(
          "Reading bills",
          await supabaseAdmin
            .from("dining_sessions")
            .select("id")
            .in("id", ids)
            .eq("payment_status", "unpaid")
            .is("merged_into", null),
        ),
    ),
  ]);
  // The same as `watchTable`: somebody there still has to pay, or to be served.
  const isFree = (id: string) =>
    !open.orders.some(({ tableId }) => tableId === id) &&
    tables.some(
      (table) =>
        table.id === id &&
        table.active &&
        !table.dining_sessions.some(
          ({ merged_into, orders }) =>
            merged_into === null && orders.some(({ status }) => status !== "cancelled"),
        ),
    );

  return kept.map(({ row, cart }): HeldRow => {
    const member = members.find(({ id }) => id === row.user_id);
    const own = coupons.find(({ id, user_id }) => id === cart.couponId && user_id === row.user_id);
    const coupon: Coupon | null = own ? toCoupon(own) : null;
    const placeGone = cart.bill
      ? !bills.some(({ id }) => id === cart.bill!.id)
      : cart.table !== null && !isFree(cart.table.id);
    return {
      cart,
      memberId: row.user_id,
      typedName: row.customer_name ?? "",
      order: {
        id: row.id,
        number: heldNo(row.number),
        mode: cart.mode,
        tableNo: (cart.bill ?? cart.table)?.tableNo ?? null,
        onBill: cart.bill !== null,
        name: member ? (member.display_name ?? member.full_name) : row.customer_name,
        member: member
          ? {
              avatar: member.avatar_key,
              tier: { en: member.membership_tiers.name_en, zh: member.membership_tiers.name_zh },
              points: member.points,
            }
          : null,
        lines: cart.lines,
        note: cart.note,
        total: row.total_sen / 100,
        heldAt: Date.parse(row.held_at),
        heldBy: row.held_name,
        check: checkHeld(cart, unsold, coupon, placeGone),
        ended:
          row.state !== "held" && row.ended_at
            ? {
                state: row.state === "deleted" ? "deleted" : "resumed",
                by: row.ended_name ?? "",
                device: row.ended_at_device,
                at: Date.parse(row.ended_at),
              }
            : null,
      },
    };
  });
}

/** Null for whoever does not take orders there. */
export async function readHeld(actor: Actor, branchId: string): Promise<HeldOrders | null> {
  if (!(await may(actor, branchId, "orders"))) return null;
  const orders = (await readHeldRows(branchId)).map(({ order }) => order);
  return {
    at: Date.now(),
    held: orders.filter(({ ended }) => ended === null),
    ended: orders.filter(({ ended }) => ended !== null),
  };
}

/** An order to put on hold; `requestId` is made once for it, so a repeated tap holds it once. */
export type Hold = { requestId: string; order: CounterOrder };

/** What goes to the database, or null when there is nothing in it that could be held. */
async function toHold({ requestId, order }: Hold): Promise<Json | null> {
  const cart = toHeldCart(order);
  if (cart.lines.length === 0 || !priceCart(order.lines, allDishes)) return null;
  const coupon =
    order.memberId && order.couponId
      ? (await readCoupons([order.memberId])).find(({ id }) => id === order.couponId)
      : undefined;
  return {
    requestId,
    cart: { ...cart, couponId: coupon?.id ?? null },
    total: totalsOf(order.lines, order.mode, coupon ? toCoupon(coupon) : null).total * 100,
    memberId: order.memberId,
    name: order.memberId ? null : order.name,
  };
}
const ERASED = /account_erased/;

export async function holdOrder(actor: Actor, branchId: string, hold: Hold): Promise<HoldResult> {
  const p_hold = await toHold(hold);
  if (!p_hold) return { result: "invalid" };
  const answer = await supabaseAdmin.rpc("hold_order", {
    ...by(actor),
    p_branch_id: branchId,
    p_hold,
  });
  if (answer.error && ERASED.test(answer.error.message)) return { result: "member" };
  const held = said<
    { result: "held"; id: string; number: number } | Exclude<HoldResult, { id: string }>
  >("hold_order", answer);
  return held.result === "held" ? { ...held, number: heldNo(held.number) } : held;
}

type Ended =
  | Extract<ResumeResult, { result: "resumed" | "deleted" }>
  | { result: "forbidden" | "gone" | "not_held" | "failed" }
  | { result: "done"; number: number };
async function endHeld(
  actor: Actor,
  branchId: string,
  id: string,
  action: "resume" | "delete",
  requestId: string,
  p_hold?: Json,
): Promise<Ended | { result: "member" }> {
  const answer = await supabaseAdmin.rpc("end_held_order", {
    ...by(actor),
    p_branch_id: branchId,
    p_held_id: id,
    p_action: action,
    p_request_id: requestId,
    ...(p_hold && { p_hold }),
  });
  if (answer.error && ERASED.test(answer.error.message)) return { result: "member" };
  return said<Ended>("end_held_order", answer);
}

/**
 * Takes an order off hold for this counter, with today's prices and without what is sold out. `seen` is the
 * total that was shown, in Ringgit: when it is another one now, it is shown again first. With `hold`, the order
 * that is open here takes its place in the same step.
 */
export async function resumeHeld(
  actor: Actor,
  branchId: string,
  { id, requestId, seen, hold }: { id: string; requestId: string; seen: number; hold: Hold | null },
): Promise<ResumeResult> {
  if (!(await may(actor, branchId, "orders"))) return { result: "forbidden" };
  const [found] = await readHeldRows(branchId, id);
  if (!found) return { result: "gone" };
  const { order, cart, memberId, typedName } = found;
  if (!order.ended && order.check.total !== seen) return { result: "changed", held: order };
  const p_hold = hold ? await toHold(hold) : undefined;
  if (p_hold === null) return { result: "not_held" };
  const ended = await endHeld(actor, branchId, id, "resume", requestId, p_hold);
  if (ended.result !== "done") return ended;
  const { check } = order;
  return {
    result: "done",
    number: order.number,
    order: {
      id: cart.id,
      mode: cart.mode,
      table: check.placeGone ? null : cart.table,
      bill: check.placeGone ? null : cart.bill,
      lines: check.cart,
      memberId,
      couponId: check.trouble ? null : (check.coupon?.id ?? null),
      name: typedName,
      note: cart.note,
    },
  };
}

export async function deleteHeld(
  actor: Actor,
  branchId: string,
  id: string,
  requestId: string,
): Promise<DeleteHeldResult> {
  const ended = await endHeld(actor, branchId, id, "delete", requestId);
  if (ended.result === "done") return { result: "done" };
  return ended.result === "not_held" ? { result: "failed" } : ended;
}
