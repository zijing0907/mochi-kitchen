import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { atBranch } from "./counter-schema";
import {
  MAX_REFUND_NOTE,
  REFUND_ACTIONS,
  REFUND_REASONS,
  type ApproveResult,
  type AskResult,
  type Refund,
  type RefundOrder,
} from "./refund";
import { approveRefund, askRefund, doRefund, readRefundOrder } from "./refund.server";
import { requireStaff } from "./require-staff";

const uuid = z.string().uuid();

/** An order with what can be given back of it. Null when it is not for this person to do that. */
export const getRefundOrder = createServerFn({ method: "GET" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ orderId: uuid }).parse(d))
  .handler(({ data, context }): Promise<RefundOrder | null> =>
    readRefundOrder(context.actor, data.orderId),
  );

/** Asks for a refund. The same request twice is one refund, and an order has only one at a time. */
export const askForRefund = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    atBranch
      .extend({
        requestId: uuid,
        orderId: uuid,
        items: z.record(z.string().max(200), z.number().int().min(1).max(99)).nullable(),
        reason: z.enum(REFUND_REASONS),
        otherOrderNo: z.string().trim().max(20),
        note: z.string().trim().max(MAX_REFUND_NOTE),
        expected: z.number().int().min(0),
      })
      .parse(d),
  )
  .handler(({ data: { branchId, ...request }, context }): Promise<AskResult> =>
    askRefund(context.actor, branchId, request),
  );

/** A manager approves one refund of that amount with their PIN. */
export const approveOneRefund = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    z
      .object({
        id: uuid,
        amount: z.number().int().min(1),
        pin: z.string().regex(/^\d{6}$/),
      })
      .parse(d),
  )
  .handler(({ data, context }): Promise<ApproveResult> => approveRefund(context.actor, data));

/** How a refund is doing; `action` cancels it, says that the cash was returned, or answers for the pretend bank. */
export const doWithRefund = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ id: uuid, action: z.enum(REFUND_ACTIONS) }).parse(d))
  .handler(({ data, context }): Promise<Refund | null> =>
    doRefund(context.actor, data.id, data.action),
  );
