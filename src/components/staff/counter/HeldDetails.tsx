import {
  ChevronLeft,
  CirclePause,
  Ellipsis,
  Play,
  StickyNote,
  Trash2,
  UserRound,
  UserRoundCheck,
} from "lucide-react";

import { useLineText } from "@/components/OrderParts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { parseLineKey } from "@/lib/cart";
import type { HeldOrder } from "@/lib/counter";
import { useI18n } from "@/lib/i18n";
import { rm } from "@/lib/pickup";
import { useClock } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { backLink, DetailsCard } from "../DetailsCard";
import { menu, menuItem } from "../styles";
import { goButton } from "./dialog";
import { useHeldName } from "./HeldList";
import { MemberFace } from "./MemberFace";
import { Rows } from "./Rows";
import { useCouponName } from "./use-coupon-name";

/** An order on hold as it was then: what is in it, for whom, and what it came to. */
export function HeldDetails({
  order,
  busy,
  onBack,
  onResume,
  onDelete,
  className,
}: {
  order: HeldOrder;
  busy: boolean;
  onBack: () => void;
  onResume: () => void;
  onDelete: () => void;
  className?: string;
}) {
  const { t, tn, fill, pick } = useI18n();
  const name = useHeldName();
  const clock = useClock();
  const lineText = useLineText();
  const couponName = useCouponName();
  const { ended, member, check } = order;
  const subtotal = order.lines.reduce((sum, { qty, price }) => sum + qty * price, 0);
  const said = ended && { name: ended.by, at: clock(ended.at) };
  return (
    <DetailsCard
      label={name(order)}
      className={className}
      back={
        <button type="button" onClick={onBack} className={backLink}>
          <ChevronLeft aria-hidden="true" className="size-5" />
          {t("heldOrders")}
        </button>
      }
      actions={
        <div className="w-full">
          <Rows
            className="mb-3"
            rows={[
              { label: t("subtotal"), value: rm(subtotal) },
              ...(subtotal > order.total
                ? [
                    {
                      label: check.coupon ? couponName(check.coupon) : t("coupon"),
                      value: `−${rm(subtotal - order.total)}`,
                      tone: "good" as const,
                    },
                  ]
                : []),
              { label: t("total"), value: rm(order.total), tone: "total" },
            ]}
          />
          <button
            type="button"
            disabled={ended !== null || busy}
            onClick={onResume}
            className={cn(goButton, "w-full")}
          >
            {!ended && <Play aria-hidden="true" className="size-5" />}
            {t(
              !ended
                ? "resumeOrder"
                : ended.state === "resumed"
                  ? "alreadyResumed"
                  : "alreadyDeleted",
            )}
          </button>
        </div>
      }
    >
      <div className="flex min-h-11 flex-wrap items-center gap-x-2.5 gap-y-1">
        <h2 className="mr-auto text-[1.6rem] leading-tight font-extrabold tracking-tight">
          {name(order)}
        </h2>
        <span
          className={cn(
            "flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.95rem] leading-tight font-bold",
            ended ? "bg-busy-soft text-busy" : "bg-warn-soft text-warn",
          )}
        >
          {ended ? (
            <UserRoundCheck aria-hidden="true" className="size-4.5" />
          ) : (
            <CirclePause aria-hidden="true" className="size-4.5" />
          )}
          {t(!ended ? "onHold" : ended.state === "resumed" ? "resumedState" : "deletedState")}
        </span>
        {!ended && (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={t("moreActions")}
              className="flex size-11 items-center justify-center rounded-[0.7rem] border border-[oklch(0.83_0.018_48)] outline-hidden hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary/50"
            >
              <Ellipsis aria-hidden="true" className="size-5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className={menu}>
              <DropdownMenuItem
                onSelect={onDelete}
                className={cn(menuItem, "font-semibold text-destructive focus:text-destructive")}
              >
                <Trash2 aria-hidden="true" className="size-5" />
                {t("deleteOrder")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <p className="mb-3 text-[0.97rem] text-muted-foreground">
        {fill("heldByAt", { name: order.heldBy, at: clock(order.heldAt) })}
      </p>
      {ended && said && (
        <p
          role="status"
          className="mb-3 flex items-center gap-2.5 rounded-xl bg-busy-soft px-3.5 py-3 font-bold"
        >
          <UserRoundCheck aria-hidden="true" className="size-5.5 shrink-0" />
          {ended.state === "deleted"
            ? fill("deletedAt", said)
            : ended.device
              ? fill("resumedOn", { ...said, device: ended.device })
              : fill("resumedAt", said)}
        </p>
      )}
      {(member || order.name) && (
        <div
          className={cn(
            "flex min-h-13 items-center gap-3 rounded-[0.8rem] px-3.5 py-1.5 font-bold",
            member ? "bg-secondary/55 pl-2.5" : "bg-muted",
          )}
        >
          {member ? (
            <MemberFace avatar={member.avatar} />
          ) : (
            <UserRound aria-hidden="true" className="size-5.5 shrink-0" />
          )}
          <span className="min-w-0 flex-1 truncate">
            {order.name ?? t("memberLabel")}
            <span className="ml-2 text-[0.95rem] font-semibold text-muted-foreground">
              {member ? pick(member.tier) : t("guestLabel")}
            </span>
          </span>
          {member && <span className="shrink-0">{tn("pointsCount", member.points)}</span>}
        </div>
      )}
      <ul>
        {order.lines.map(({ key, qty, price }) => {
          const { dishId, choices } = parseLineKey(key);
          const text = lineText({ key, dishId, choices, qty });
          return (
            <li
              key={key}
              data-testid="held-line"
              className="grid min-h-17.5 grid-cols-[3.25rem_1.9rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-line py-2 text-[1.05rem] font-bold"
            >
              <img src={text.image} alt="" className="h-12.5 w-13 rounded-[0.55rem] object-cover" />
              <span className="text-muted-foreground tabular-nums">{qty}×</span>
              <span className="min-w-0 leading-tight">
                {text.name}
                {text.options && (
                  <span className="mt-0.5 block text-[0.92rem] font-medium text-muted-foreground">
                    {text.options}
                  </span>
                )}
                {!ended && check.soldOut.includes(key) && (
                  <span className="mt-0.5 block text-[0.92rem] text-warn">{t("soldOut")}</span>
                )}
              </span>
              <span className="whitespace-nowrap tabular-nums">{rm(price * qty)}</span>
            </li>
          );
        })}
      </ul>
      {order.note && (
        <p className="flex min-h-13 items-center gap-2.5 py-2 font-semibold text-muted-foreground">
          <StickyNote aria-hidden="true" className="size-5 shrink-0" />
          <span className="min-w-0 wrap-anywhere">{order.note}</span>
        </p>
      )}
    </DetailsCard>
  );
}
