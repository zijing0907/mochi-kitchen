import { supabaseAdmin } from "@/integrations/supabase/client.server";

import type {
  ApproveDecisionResult,
  CallResult,
  Choice,
  CloseReason,
  CustomerResult,
  DecideResult,
  FindResult,
  HandoverBoard,
  HandResult,
  ReplaceResult,
  ReturnResult,
  UndoResult,
} from "./handover";
import { pinCode } from "./pins.server";
import type { Actor } from "./staff";
import { by } from "./staff-actor.server";

// Handing over pickups and deliveries. Every rule of it is in the functions of migration 0025, each in one step with
// what it changes, and with who may do it.

type Answer = { data: unknown; error: { message: string } | null };
/** Says what did not work, and never with what. */
function failed(what: string, { error }: Answer): boolean {
  if (error) console.error(`${what} failed`, error.message);
  return error !== null;
}
/** What a function of the database answered: an object that says what became of it, or only that word. */
const told = <T extends { result: string }>(
  what: string,
  answer: Answer,
): T | { result: "failed" } =>
  failed(what, answer) || !answer.data ? { result: "failed" } : (answer.data as T);
const word = <T extends string>(what: string, answer: Answer): T | "failed" =>
  failed(what, answer) || !answer.data ? "failed" : (answer.data as T);

function toBoard(data: unknown): HandoverBoard | null {
  const board = data as
    ({ warn: number; late: number; hold: number } & Pick<HandoverBoard, "at" | "orders">) | null;
  return (
    board && {
      at: board.at,
      limits: { warn: board.warn, late: board.late },
      holdMinutes: board.hold,
      orders: board.orders,
    }
  );
}

/**
 * Every pickup and delivery that is not over, at one branch or (null) in the whole café. Null for whoever does not hand
 * orders over there. Looking also brings the demo's riders up to date, and makes count what cannot be undone any more.
 */
export async function readHandover(
  actor: Actor,
  branchId: string | null,
): Promise<HandoverBoard | null> {
  const answer = await supabaseAdmin.rpc("handover_board", {
    ...by(actor),
    p_branch_id: branchId as string,
  });
  if (failed("handover_board", answer)) throw new Error("Could not load pickups and deliveries");
  return toBoard(answer.data);
}

/** The same with only one of them, also after it is over. */
export async function readHandoverOrder(
  actor: Actor,
  orderId: string,
): Promise<HandoverBoard | null> {
  const answer = await supabaseAdmin.rpc("handover_order", { ...by(actor), p_order_id: orderId });
  if (failed("handover_order", answer)) throw new Error("Could not load the order");
  return toBoard(answer.data);
}

/** Finds a pickup by its number, among today's at that branch, or by the order that its QR code names. */
export const findPickup = async (
  actor: Actor,
  branchId: string,
  { number, orderId, requestId }: FindRequest,
): Promise<FindResult> =>
  told<FindResult>(
    "find_pickup",
    await supabaseAdmin.rpc("find_pickup", {
      ...by(actor),
      p_branch_id: branchId,
      p_number: number as string,
      p_order_id: orderId as string,
      p_request_id: requestId,
    }),
  );
export type FindRequest = {
  /** The three digits after the P, or the order that the code names. */
  number: string | null;
  orderId: string | null;
  /** Made by the page for each time it asks. With a code, it proves later that one was read. */
  requestId: string;
};

/** Gives an order to whoever collects it. `scan` is the request with which its code was read, if it was. */
export const collectOrder = async (
  actor: Actor,
  { orderId, scan, requestId }: { orderId: string; scan: string | null; requestId: string },
): Promise<HandResult> =>
  told<HandResult>(
    "collect_order",
    await supabaseAdmin.rpc("collect_order", {
      ...by(actor),
      p_order_id: orderId,
      p_scan: scan as string,
      p_request_id: requestId,
    }),
  );

/** Takes back what this person did, for the few seconds until it counts. */
export const undoStep = async (actor: Actor, stepId: string): Promise<UndoResult> =>
  word<UndoResult>(
    "undo_handover",
    await supabaseAdmin.rpc("undo_handover", { ...by(actor), p_step_id: stepId }),
  );

/** Somebody called a customer whose order has waited for long. */
export const noteCall = async (
  actor: Actor,
  { orderId, requestId }: { orderId: string; requestId: string },
): Promise<CallResult> =>
  word<CallResult>(
    "note_call",
    await supabaseAdmin.rpc("note_call", {
      ...by(actor),
      p_order_id: orderId,
      p_request_id: requestId,
    }),
  );

export type RiderRequest = {
  orderId: string;
  /** The rider that the page showed. */
  assignmentId: string;
  requestId: string;
};
/** Gives a delivery to its rider. `here`: staff see the rider, before the rider's own app said so. */
export const handToRider = async (
  actor: Actor,
  { orderId, assignmentId, requestId, here }: RiderRequest & { here: boolean },
): Promise<HandResult> =>
  told<HandResult>(
    "hand_to_rider",
    await supabaseAdmin.rpc("hand_to_rider", {
      ...by(actor),
      p_order_id: orderId,
      p_assignment_id: assignmentId,
      p_here: here,
      p_request_id: requestId,
    }),
  );

/** Asks for another rider. The one before may not take the order any more. */
export const replaceRider = async (
  actor: Actor,
  { orderId, assignmentId, requestId, reason }: RiderRequest & { reason: "mismatch" | "late" },
): Promise<ReplaceResult> =>
  told<ReplaceResult>(
    "replace_rider",
    await supabaseAdmin.rpc("replace_rider", {
      ...by(actor),
      p_order_id: orderId,
      p_assignment_id: assignmentId,
      p_reason: reason,
      p_request_id: requestId,
    }),
  );

export type CustomerNote = {
  failureId: string;
  what: "answered" | "no_answer" | "called_back";
  /** Where they wait, if they said so. */
  note: string;
  requestId: string;
};
/** What the customer of an undelivered order said on the phone, or that nobody answered. */
export const noteCustomer = async (
  actor: Actor,
  { failureId, what, note, requestId }: CustomerNote,
): Promise<CustomerResult> =>
  told<CustomerResult>(
    "note_customer",
    await supabaseAdmin.rpc("note_customer", {
      ...by(actor),
      p_failure_id: failureId,
      p_what: what,
      p_note: note,
      p_request_id: requestId,
    }),
  );

/** A manager's PIN at the cashier's: good for one decision about one order. It signs nobody in. */
export const approveDecision = async (
  actor: Actor,
  { failureId, pin }: { failureId: string; pin: string },
): Promise<ApproveDecisionResult> =>
  told<ApproveDecisionResult>(
    "approve_decision",
    await supabaseAdmin.rpc("approve_decision", {
      ...by(actor),
      p_failure_id: failureId,
      p_pin: pinCode(pin),
    }),
  );

export type Decision = {
  failureId: string;
  choice: Choice;
  /** Only for closing it without a refund. */
  reason: CloseReason | null;
  note: string;
  /** What the page showed as the refund, in sen. */
  expected: number;
  /** What a manager's PIN at the cashier's gave, or, for a refund on the manager's own page, their PIN. */
  approval: string | null;
  pin: string | null;
  requestId: string;
};
/** What becomes of an order that did not arrive. Only the first decision counts. */
export const decideFailure = async (
  actor: Actor,
  { failureId, choice, reason, note, expected, approval, pin, requestId }: Decision,
): Promise<DecideResult> =>
  told<DecideResult>(
    "decide_failure",
    await supabaseAdmin.rpc("decide_failure", {
      ...by(actor),
      p_failure_id: failureId,
      p_choice: choice,
      p_reason: reason as string,
      p_note: note,
      p_expected_sen: expected,
      p_approval: approval as string,
      p_pin: (pin && pinCode(pin)) as string,
      p_request_id: requestId,
    }),
  );

/** Staff have an undelivered order in their hands again: from now on it is kept for its customer. */
export const confirmReturn = async (
  actor: Actor,
  { failureId, requestId }: { failureId: string; requestId: string },
): Promise<ReturnResult> =>
  word<ReturnResult>(
    "confirm_return",
    await supabaseAdmin.rpc("confirm_return", {
      ...by(actor),
      p_failure_id: failureId,
      p_request_id: requestId,
    }),
  );
