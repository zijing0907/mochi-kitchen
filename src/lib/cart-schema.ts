import { z } from "zod";

/** A cart as a browser sends it: only what was chosen and how many. The server prices it. */
export const cartSchema = z
  .record(z.string().max(200), z.number().int().min(1).max(99))
  .refine((cart) => Object.keys(cart).length <= 60, "Too many lines");
