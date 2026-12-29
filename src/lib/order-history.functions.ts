import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import {
  HISTORY_MODES,
  HISTORY_RANGES,
  HISTORY_TABS,
  type HistoryPage,
  type OrderDetail,
} from "./order-history";
import { readHistory, readOrderDetail, reviewDiningVisit } from "./order-history.server";
import type { ReviewResult } from "./order-types";

const historyFields = {
  tab: z.enum(HISTORY_TABS),
  mode: z.enum(HISTORY_MODES),
  range: z.enum(HISTORY_RANGES),
  query: z.string().max(40),
  page: z.number().int().min(1).max(500),
};
const guest = { guestToken: z.string().uuid() };

/** One page of the signed-in member's own order history. */
export const getOrderHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(historyFields).parse(d))
  .handler(({ data, context }): Promise<HistoryPage> =>
    readHistory({ userId: context.userId, guestToken: null }, data, data.page),
  );

/** One page of the orders placed from this browser as a guest. Needs the browser's private code. */
export const getGuestOrderHistory = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...historyFields, ...guest }).parse(d))
  .handler(({ data }): Promise<HistoryPage> =>
    readHistory({ userId: null, guestToken: data.guestToken }, data, data.page),
  );

const detailFields = { orderId: z.string().uuid() };

/** A member's own order with its payments, points and coupon; null for anyone else's. */
export const getOrderDetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(detailFields).parse(d))
  .handler(({ data, context }): Promise<OrderDetail | null> =>
    readOrderDetail({ userId: context.userId, guestToken: null }, data.orderId),
  );

/** A guest's own order; null unless it was placed with this browser's private code. */
export const getGuestOrderDetail = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...detailFields, ...guest }).parse(d))
  .handler(({ data }): Promise<OrderDetail | null> =>
    readOrderDetail({ userId: null, guestToken: data.guestToken }, data.orderId),
  );

const visitReviewFields = {
  sessionId: z.string().uuid(),
  food: z.number().int().min(1).max(5),
  experience: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500),
};

/** A member rates their own paid dining visit, once. */
export const reviewVisit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(visitReviewFields).parse(d))
  .handler(({ data, context }): Promise<ReviewResult> =>
    reviewDiningVisit({ ...data, userId: context.userId, guestToken: null }),
  );

/** A guest rates the paid dining visit from their browser, once. Needs the browser's private code. */
export const reviewGuestVisit = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...visitReviewFields, ...guest }).parse(d))
  .handler(({ data }): Promise<ReviewResult> => reviewDiningVisit({ ...data, userId: null }));
