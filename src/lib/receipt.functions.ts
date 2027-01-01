import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { RECEIPT_WAYS, type ReceiptCopy, type ReceiptInfo } from "./receipt";
import { copyReceipt, readReceipt } from "./receipt.server";
import { requireStaff } from "./require-staff";

const uuid = z.string().uuid();
const what = z.union([
  z.object({ paymentId: uuid }).strict(),
  z.object({ orderId: uuid }).strict(),
  z.object({ refundId: uuid }).strict(),
]);

/** A receipt to look at. Null when there is none, or it is not for this person to see. */
export const getReceipt = createServerFn({ method: "GET" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ what }).parse(d))
  .handler(({ data, context }): Promise<ReceiptInfo | null> =>
    readReceipt(context.actor, data.what),
  );

/** Prints it or sends it by email. In the demo, `fails` is what the pretend printer or email answers. */
export const copyReceiptNow = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    z
      .object({
        what,
        requestId: uuid,
        way: z.enum(RECEIPT_WAYS),
        to: z.string().trim().email().max(255).nullable(),
        later: z.boolean(),
        fails: z.boolean(),
      })
      .parse(d),
  )
  .handler(({ data: { what: of, ...request }, context }): Promise<ReceiptCopy | null> =>
    copyReceipt(context.actor, of, request),
  );
