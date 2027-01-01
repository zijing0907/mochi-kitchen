import { z } from "zod";

import { cartSchema } from "./cart-schema";
import { COUNTER_MODES, MAX_NAME, MAX_NOTE } from "./counter";

// What the counter's server functions accept.

const uuid = z.string().uuid();
/** Always one branch: nothing is sold for the whole café. */
export const atBranch = z.object({ branchId: uuid });
const table = z.object({ id: uuid, tableNo: z.string().max(20) });
/** The order that is open at a counter. */
export const counterOrder = z.object({
  id: uuid,
  mode: z.enum(COUNTER_MODES),
  table: table.nullable(),
  bill: table.extend({ guest: z.boolean(), hasCoupon: z.boolean() }).nullable(),
  lines: cartSchema,
  memberId: uuid.nullable(),
  couponId: uuid.nullable(),
  name: z.string().trim().max(MAX_NAME),
  note: z.string().trim().max(MAX_NOTE),
});
