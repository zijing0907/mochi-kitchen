import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  CHOICES,
  CLOSE_REASONS,
  MAX_CLOSE_NOTE,
  MAX_MEETING_NOTE,
  type ApproveDecisionResult,
  type CallResult,
  type CustomerResult,
  type DecideResult,
  type FindResult,
  type HandoverBoard,
  type HandResult,
  type ReplaceResult,
  type ReturnResult,
  type UndoResult,
} from "./handover";
import {
  approveDecision,
  collectOrder,
  confirmReturn,
  decideFailure,
  findPickup,
  handToRider,
  noteCall,
  noteCustomer,
  readHandover,
  readHandoverOrder,
  replaceRider,
  undoStep,
} from "./handover.server";
import { requireStaff } from "./require-staff";

// Handing over pickups and deliveries, see `handover.server.ts`. What somebody may do there is decided with
// everything they do. `requestId` is made for each tap, so that one arriving twice is one.

const uuid = z.string().uuid();
const pin = z.string().regex(/^\d{6}$/);
const forOrder = z.object({ orderId: uuid, requestId: uuid });
const forRider = forOrder.extend({ assignmentId: uuid });
const forFailure = z.object({ failureId: uuid, requestId: uuid });

/** Every pickup and delivery that is not over, at a branch or in the whole café. Null for whoever does not look after them. */
export const getHandover = createServerFn({ method: "GET" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ branchId: uuid.nullable() }).parse(d))
  .handler(({ data, context }): Promise<HandoverBoard | null> =>
    readHandover(context.actor, data.branchId),
  );

/** One of them, also after it is over. */
export const getHandoverOrder = createServerFn({ method: "GET" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ orderId: uuid }).parse(d))
  .handler(({ data, context }): Promise<HandoverBoard | null> =>
    readHandoverOrder(context.actor, data.orderId),
  );

/** Finds a pickup by its number or by what its QR code says. */
export const findOnePickup = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    z
      .object({
        branchId: uuid,
        number: z
          .string()
          .regex(/^\d{3}$/)
          .nullable(),
        orderId: uuid.nullable(),
        requestId: uuid,
      })
      .refine(({ number, orderId }) => (number === null) !== (orderId === null))
      .parse(d),
  )
  .handler(({ data: { branchId, ...what }, context }): Promise<FindResult> =>
    findPickup(context.actor, branchId, what),
  );

/** Marks a pickup as collected. It can be undone for five seconds. */
export const collectPickup = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => forOrder.extend({ scan: uuid.nullable() }).parse(d))
  .handler(({ data, context }): Promise<HandResult> => collectOrder(context.actor, data));

/** Gives a delivery to its rider. It can be undone for five seconds. */
export const giveToRider = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => forRider.extend({ here: z.boolean() }).parse(d))
  .handler(({ data, context }): Promise<HandResult> => handToRider(context.actor, data));

/** Undoes the last of these. */
export const undoHandover = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ stepId: uuid }).parse(d))
  .handler(({ data, context }): Promise<UndoResult> => undoStep(context.actor, data.stepId));

/** Somebody called a customer from the shop phone. */
export const noteCustomerCall = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => forOrder.parse(d))
  .handler(({ data, context }): Promise<CallResult> => noteCall(context.actor, data));

/** Asks for another rider. */
export const askForNewRider = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => forRider.extend({ reason: z.enum(["mismatch", "late"]) }).parse(d))
  .handler(({ data, context }): Promise<ReplaceResult> => replaceRider(context.actor, data));

/** What the customer of an undelivered order said on the phone. */
export const noteCustomerAnswer = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    forFailure
      .extend({
        what: z.enum(["answered", "no_answer", "called_back"]),
        note: z.string().trim().max(MAX_MEETING_NOTE),
      })
      .parse(d),
  )
  .handler(({ data, context }): Promise<CustomerResult> => noteCustomer(context.actor, data));

/** A manager's PIN at the cashier's, for one decision. */
export const approveOneDecision = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ failureId: uuid, pin }).parse(d))
  .handler(({ data, context }): Promise<ApproveDecisionResult> =>
    approveDecision(context.actor, data),
  );

/** What becomes of an order that did not reach its customer. */
export const decideUndelivered = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    forFailure
      .extend({
        choice: z.enum(CHOICES),
        reason: z.enum(CLOSE_REASONS).nullable(),
        note: z.string().trim().max(MAX_CLOSE_NOTE),
        expected: z.number().int().min(0),
        approval: uuid.nullable(),
        pin: pin.nullable(),
      })
      .parse(d),
  )
  .handler(({ data, context }): Promise<DecideResult> => decideFailure(context.actor, data));

/** An undelivered order is back at the branch. */
export const confirmOrderBack = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => forFailure.parse(d))
  .handler(({ data, context }): Promise<ReturnResult> => confirmReturn(context.actor, data));
