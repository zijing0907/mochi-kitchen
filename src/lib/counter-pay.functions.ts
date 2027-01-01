import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { COUNTER_METHODS } from "./counter";
import {
  MAX_CASH,
  PAYMENT_ACTIONS,
  type CounterPayment,
  type OpenBills,
  type StartResult,
} from "./counter-pay";
import { lookAtPayment, readOpenBills, startPayment } from "./counter-pay.server";
import { atBranch, counterOrder } from "./counter-schema";
import { requireStaff } from "./require-staff";

const uuid = z.string().uuid();
const sen = z.number().int().min(0);
/** More people do not sit at one table. */
const MAX_BILLS = 30;

/** The branch's tables with a bill to be paid. Null for whoever does not take payments there. */
export const getOpenBills = createServerFn({ method: "GET" })
  .middleware([requireStaff])
  .inputValidator((d) => atBranch.parse(d))
  .handler(({ data, context }): Promise<OpenBills | null> =>
    readOpenBills(context.actor, data.branchId),
  );

/** Takes a payment for bills or for a takeaway order. The same request twice is one payment. */
export const startCounterPayment = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    atBranch
      .extend({
        requestId: uuid,
        method: z.enum(COUNTER_METHODS),
        expected: sen,
        received: sen.max(MAX_CASH).nullable(),
        what: z.union([
          z.object({ bills: z.array(uuid).min(1).max(MAX_BILLS) }).strict(),
          z.object({ order: counterOrder }).strict(),
        ]),
      })
      .parse(d),
  )
  .handler(({ data: { branchId, ...request }, context }): Promise<StartResult> =>
    startPayment(context.actor, branchId, request),
  );

/** How a payment is doing; `action` cancels it first, or answers for the pretend terminal or bank. */
export const lookAtCounterPayment = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ id: uuid, action: z.enum(PAYMENT_ACTIONS) }).parse(d))
  .handler(({ data, context }): Promise<CounterPayment | null> =>
    lookAtPayment(context.actor, data.id, data.action),
  );
