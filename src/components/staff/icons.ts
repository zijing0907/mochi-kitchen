import {
  Bike,
  createLucideIcon,
  CupSoda,
  ShoppingBag,
  Utensils,
  Zap,
  type LucideIcon,
} from "lucide-react";

import type { Mode } from "@/lib/menu";

/** The icon library has no café table, so it is drawn its way. With `fill="currentColor"` its top is solid. */
export const CafeTable = createLucideIcon("cafe-table", [
  ["rect", { x: "2", y: "5.5", width: "20", height: "5", rx: "1.5", key: "top" }],
  ["path", { d: "M6 10.5v8M18 10.5v8", key: "legs" }],
]);

export const MODE_ICONS: Record<Mode, LucideIcon> = {
  dinein: Utensils,
  pickup: ShoppingBag,
  delivery: Bike,
  takeaway: CupSoda,
  express: Zap,
};
