import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  toMemberCode,
  type CounterInfo,
  type CounterMember,
  type DeleteHeldResult,
  type HeldOrders,
  type HoldResult,
  type ResumeResult,
  type SendResult,
} from "./counter";
import {
  deleteHeld,
  findMembers,
  holdOrder,
  readCounter,
  readHeld,
  resumeHeld,
  sendRound,
} from "./counter.server";
import { atBranch, counterOrder } from "./counter-schema";
import { toMyMobile } from "./pickup";
import { requireStaff } from "./require-staff";

const uuid = z.string().uuid();
const hold = z.object({ requestId: uuid, order: counterOrder });
const heldOrder = atBranch.extend({ id: uuid, requestId: uuid });

/** What the cashier's page has to know about its branch. Null for whoever does not take orders there. */
export const getCounter = createServerFn({ method: "GET" })
  .middleware([requireStaff])
  .inputValidator((d) => atBranch.parse(d))
  .handler(({ data, context }): Promise<CounterInfo | null> =>
    readCounter(context.actor, data.branchId),
  );

/**
 * Looks for a member by phone number, by the code on their card, or again by id. A phone number is sent in the
 * request's body, so it is in no address and no log.
 */
export const findMember = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    atBranch
      .extend({
        search: z.union([
          z.object({ id: uuid }).strict(),
          z.object({ phone: z.string().max(30) }).strict(),
          z.object({ code: z.string().max(30) }).strict(),
        ]),
      })
      .parse(d),
  )
  .handler(({ data: { branchId, search }, context }): Promise<CounterMember[] | null> => {
    const phone = "phone" in search ? toMyMobile(search.phone) : null;
    const code = "code" in search ? toMemberCode(search.code) : null;
    const known = "id" in search ? search : phone ? { phone } : code ? { code } : null;
    return known ? findMembers(context.actor, branchId, known) : Promise.resolve([]);
  });

/** Sends what was ordered at a table to the kitchen, before it is paid for. */
export const sendToKitchen = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    atBranch.extend({ order: counterOrder, expected: z.number().int().min(0) }).parse(d),
  )
  .handler(({ data: { branchId, order, expected }, context }): Promise<SendResult> => {
    const { bill, table } = order;
    const to = bill ? { billId: bill.id } : table && { tableId: table.id };
    if (order.mode !== "dinein" || !to) return Promise.resolve({ result: "invalid" });
    return sendRound(context.actor, branchId, order, to, expected);
  });

/** The orders on hold there, as they would be if they went on now. */
export const getHeldOrders = createServerFn({ method: "GET" })
  .middleware([requireStaff])
  .inputValidator((d) => atBranch.parse(d))
  .handler(({ data, context }): Promise<HeldOrders | null> =>
    readHeld(context.actor, data.branchId),
  );

export const holdCounterOrder = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => atBranch.extend({ hold }).parse(d))
  .handler(({ data, context }): Promise<HoldResult> =>
    holdOrder(context.actor, data.branchId, data.hold),
  );

/** `seen` is the total that was shown, in Ringgit. With `hold`, the order that is open there takes its place. */
export const resumeHeldOrder = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    heldOrder.extend({ seen: z.number().int().min(0), hold: hold.nullable() }).parse(d),
  )
  .handler(({ data: { branchId, ...held }, context }): Promise<ResumeResult> =>
    resumeHeld(context.actor, branchId, held),
  );

export const deleteHeldOrder = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => heldOrder.parse(d))
  .handler(({ data: { branchId, id, requestId }, context }): Promise<DeleteHeldResult> =>
    deleteHeld(context.actor, branchId, id, requestId),
  );
