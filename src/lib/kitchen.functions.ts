import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { STATIONS, type KitchenBoard, type KitchenResult } from "./kitchen";
import {
  cancelItems,
  checkOwnPin,
  crossOff,
  enterKitchen,
  markReady,
  putBack,
  readBoard,
  saveLimits,
  seeNotices,
  undoReady,
} from "./kitchen.server";
import { requireStaff } from "./require-staff";
import type { CancelItemsResult, ExitResult, SaveLimitsResult } from "./staff";
import { MAX_LATE } from "./staff-watch";

// The kitchen display, see `kitchen.server.ts`. What somebody may do there is decided with everything they do.

const uuid = z.string().uuid();
const pin = z.string().regex(/^\d{6}$/);
const station = z.enum(STATIONS).nullable();
const branch = z.object({ branchId: uuid });
const orderAt = z.object({ orderId: uuid, station });
const key = z.string().min(1).max(300);
const minutes = z.number().int().min(1).max(MAX_LATE);

/** Everything the display shows. Null for whoever does not work in the kitchen there. */
export const getKitchenBoard = createServerFn({ method: "GET" })
  .middleware([requireStaff])
  .inputValidator((d) => branch.parse(d))
  .handler(({ data, context }): Promise<KitchenBoard | null> =>
    readBoard(context.actor, data.branchId),
  );

/** Marks an order ready, at one station or all of them. It can be taken back for five seconds. */
export const markKitchenReady = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => orderAt.extend({ press: uuid }).parse(d))
  .handler(({ data, context }): Promise<KitchenResult> => markReady(context.actor, data));

export const undoKitchenReady = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ orderId: uuid, press: uuid }).parse(d))
  .handler(({ data, context }): Promise<KitchenResult> => undoReady(context.actor, data));

/** Puts what was ready back to be made, as long as it is still there. */
export const putBackInKitchen = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => orderAt.parse(d))
  .handler(({ data, context }): Promise<KitchenResult> => putBack(context.actor, data));

/** Items that were crossed off or brought back, also those from while there was no connection. */
export const crossOffItems = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    branch
      .extend({
        marks: z
          .array(
            z.object({ orderId: uuid, key, crossed: z.boolean(), at: z.number().int().min(0) }),
          )
          .min(1)
          .max(500),
      })
      .parse(d),
  )
  .handler(({ data, context }): Promise<KitchenResult> =>
    crossOff(context.actor, data.branchId, data.marks),
  );

/** Somebody has seen what was cancelled. */
export const seeKitchenNotices = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => branch.extend({ ids: z.array(z.number().int()).min(1).max(100) }).parse(d))
  .handler(({ data, context }): Promise<KitchenResult> =>
    seeNotices(context.actor, data.branchId, data.ids),
  );

/** Keeps a shared tablet on the display until somebody enters their PIN. */
export const enterKitchenMode = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .handler(({ context }): Promise<boolean> => enterKitchen(context.actor));

/** Leaves the display in somebody's own browser. */
export const leaveKitchenMode = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ pin }).parse(d))
  .handler(({ data, context }): Promise<ExitResult> => checkOwnPin(context.actor, data.pin));

/** After how many minutes orders turn yellow and red at a branch. */
export const saveBranchLimits = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    branch
      .extend({ warn: minutes, late: minutes })
      .refine(({ warn, late }) => warn < late)
      .parse(d),
  )
  .handler(({ data: { branchId, ...limits }, context }): Promise<SaveLimitsResult> =>
    saveLimits(context.actor, branchId, limits),
  );

/** Takes items off a round at a table that is not paid for yet, or all of it. A manager's PIN approves that. */
export const cancelRoundItems = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    branch
      .extend({
        orderId: uuid,
        items: z.record(key, z.number().int().min(1).max(999)).nullable(),
        requestId: uuid,
        pin,
      })
      .parse(d),
  )
  .handler(({ data: { branchId, ...what }, context }): Promise<CancelItemsResult> =>
    cancelItems(context.actor, branchId, what),
  );
