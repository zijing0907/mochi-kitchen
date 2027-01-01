import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

import type { AtStation, KitchenBoard, KitchenOrder, KitchenResult, Mark } from "./kitchen";
import { pinCode } from "./pins.server";
import type { Actor, CancelItemsResult, ExitResult, SaveLimitsResult } from "./staff";
import { by } from "./staff-actor.server";
import type { Limits } from "./staff-watch";

// The kitchen display. Every rule of it is in the functions of migration 0024, in one step with what they change.

type Failure = { message: string } | null;
/** Says what did not work, and never with what. */
function failed(what: string, error: Failure): boolean {
  if (error) console.error(`${what} failed`, error.message);
  return error !== null;
}

/** Everything one branch's kitchen has to know, as of one moment. Null for whoever does not work there in the kitchen. */
export async function readBoard(actor: Actor, branchId: string): Promise<KitchenBoard | null> {
  const { data, error } = await supabaseAdmin.rpc("kitchen_board", {
    ...by(actor),
    p_branch_id: branchId,
  });
  if (failed("kitchen_board", error)) throw new Error("Could not load the kitchen");
  const board = data as unknown as {
    at: number;
    warn: number;
    late: number;
    tickets: KitchenOrder[];
  } | null;
  return (
    board && {
      at: board.at,
      limits: { warn: board.warn, late: board.late },
      orders: board.tickets,
    }
  );
}

/** What the database's functions answer, when it worked and when not. */
const ANSWERS: Record<string, KitchenResult> = {
  ready: "done",
  undone: "done",
  back: "done",
  seen: "done",
  too_late: "too_late",
  changed: "changed",
  forbidden: "forbidden",
  not_found: "not_found",
};
const told = (
  what: string,
  { data, error }: { data: string | null; error: Failure },
): KitchenResult => (failed(what, error) ? "failed" : (ANSWERS[data ?? ""] ?? "failed"));

/** Marks one station of an order ready, or (null) all of it. `press` is made for each tap, so that one arriving twice is one. */
export const markReady = async (
  actor: Actor,
  { orderId, station, press }: { orderId: string; station: AtStation; press: string },
): Promise<KitchenResult> =>
  told(
    "kitchen_ready",
    await supabaseAdmin.rpc("kitchen_ready", {
      ...by(actor),
      p_order_id: orderId,
      p_station: station as string,
      p_press_id: press,
    }),
  );

/** Takes that back. */
export const undoReady = async (
  actor: Actor,
  { orderId, press }: { orderId: string; press: string },
): Promise<KitchenResult> =>
  told(
    "kitchen_undo",
    await supabaseAdmin.rpc("kitchen_undo", {
      ...by(actor),
      p_order_id: orderId,
      p_press_id: press,
    }),
  );

/** What was ready is to be made again, at one station or (null) all of them. */
export const putBack = async (
  actor: Actor,
  { orderId, station }: { orderId: string; station: AtStation },
): Promise<KitchenResult> =>
  told(
    "kitchen_put_back",
    await supabaseAdmin.rpc("kitchen_put_back", {
      ...by(actor),
      p_order_id: orderId,
      p_station: station as string,
    }),
  );

/** Items that were crossed off or brought back, also a while ago. The latest tap on each counts. */
export async function crossOff(
  actor: Actor,
  branchId: string,
  marks: readonly Mark[],
): Promise<KitchenResult> {
  const { data, error } = await supabaseAdmin.rpc("kitchen_cross", {
    ...by(actor),
    p_branch_id: branchId,
    p_marks: marks as unknown as Json,
  });
  if (failed("kitchen_cross", error)) return "failed";
  return data === null ? "forbidden" : "done";
}

/** Somebody has seen that these were cancelled. */
export const seeNotices = async (
  actor: Actor,
  branchId: string,
  ids: number[],
): Promise<KitchenResult> =>
  told(
    "kitchen_got_it",
    await supabaseAdmin.rpc("kitchen_got_it", {
      ...by(actor),
      p_branch_id: branchId,
      p_notices: ids,
    }),
  );

/**
 * Keeps a shared tablet on the display from now on: it does not lock by itself, and whoever is at it is only
 * kitchen staff, until somebody enters their PIN. Somebody's own browser keeps that in mind by itself.
 */
export async function enterKitchen(actor: Actor): Promise<boolean> {
  if (typeof actor === "string") return true;
  const { data, error } = await supabaseAdmin.rpc("enter_kitchen", {
    p_actor: actor.userId,
    p_desk: actor.desk,
  });
  return !failed("enter_kitchen", error) && data === true;
}

/** Whether somebody typed their own PIN, in their own browser. On a shared tablet a PIN opens the tablet instead. */
export async function checkOwnPin(actor: Actor, pin: string): Promise<ExitResult> {
  if (typeof actor !== "string") return { result: "failed" };
  const { data, error } = await supabaseAdmin.rpc("check_own_pin", {
    p_actor: actor,
    p_pin: pinCode(pin),
  });
  return failed("check_own_pin", error) ? { result: "failed" } : (data as unknown as ExitResult);
}

/** After how many minutes orders turn yellow and red at a branch, for those who run it. */
export async function saveLimits(
  actor: Actor,
  branchId: string,
  { warn, late }: Limits,
): Promise<SaveLimitsResult> {
  const { data, error } = await supabaseAdmin.rpc("set_branch_limits", {
    ...by(actor),
    p_branch_id: branchId,
    p_warn: warn,
    p_late: late,
  });
  return failed("set_branch_limits", error) ? "failed" : (data as SaveLimitsResult);
}

/** Takes items off a round that is not paid for yet, or (null) all of it, with a manager's PIN. */
export async function cancelItems(
  actor: Actor,
  branchId: string,
  {
    orderId,
    items,
    requestId,
    pin,
  }: {
    orderId: string;
    items: Record<string, number> | null;
    requestId: string;
    pin: string;
  },
): Promise<CancelItemsResult> {
  const { data, error } = await supabaseAdmin.rpc("cancel_round_items", {
    ...by(actor),
    p_branch_id: branchId,
    p_order_id: orderId,
    p_items: items as Json,
    p_request_id: requestId,
    p_pin: pinCode(pin),
  });
  return failed("cancel_round_items", error)
    ? { result: "failed" }
    : (data as unknown as CancelItemsResult);
}
