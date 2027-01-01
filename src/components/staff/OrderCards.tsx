import { CalendarClock, Check, ChevronRight, StickyNote, type LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { useLineText } from "@/components/OrderParts";
import { useI18n, type Key } from "@/lib/i18n";
import { rm } from "@/lib/pickup";
import { moneyOf, type MoneyState, type OpenOrder, type PastOrder } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import {
  useBranchLabel,
  useModeLabel,
  useMoment,
  useOrderName,
  usePaceText,
  useStations,
} from "@/lib/staff-label";
import { readyPart, type Pace, type Watched } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import { PaceIcon, StaffModeIcon, StatePill, TONES } from "./order-parts";
import { OrderLink } from "./OrderLink";
import { StepButton, useSteps } from "./OrderSteps";
import { useSteady } from "./steady";
import { card } from "./styles";
import type { Layout } from "./use-layout";

// The orders page's orders, as a list or as a grid. What a card says is worked out in one place, and its
// button is the one every staff page has: a layout only decides where things stand.

type CardProps = {
  order: OpenOrder;
  now: number;
  /** How long it has been like this, or when it ended. */
  time: { text: string; tone: Pace["tone"] };
  /** Booked, and too early to start on. */
  later?: boolean;
  /** It has left the list, and stays only until nobody touches that. */
  over?: boolean;
  /** What to do next. null keeps its place free, so everything else stays in line; without it there is no such place. */
  action?: ReactNode;
};

/** The open orders, each with what to do next. `view` says what somebody asked to see. */
export function OpenCards({
  rows: wanted,
  all,
  now,
  layout,
  view,
}: {
  rows: readonly Watched[];
  all: readonly Watched[];
  now: number;
  layout: Layout;
  view: string;
}) {
  const { t } = useI18n();
  const { can } = useDesk();
  const paceText = usePaceText();
  const { doing } = useSteps();
  const { rows, hands, guard } = useSteady(wanted, all, view);
  const Card = CARDS[layout];
  return (
    <Cards layout={layout} {...hands}>
      {rows.map((watched) => {
        const { order, pace, gone } = watched;
        const over = gone && !doing.has(order.id);
        // Staff have no step for it: a rider comes and takes it.
        const waits = order.mode === "delivery" && order.status === "ready" && can("orders");
        return (
          <Card
            key={order.id}
            order={order}
            now={now}
            time={{ text: paceText(watched, now), tone: over ? "calm" : pace.tone }}
            later={pace.stage === "later"}
            over={over}
            action={
              over ? null : waits ? (
                <p className="text-[0.92rem] text-muted-foreground">{t("riderNext")}</p>
              ) : (
                <StepButton watched={watched} place="card" guard={guard} className="w-full" />
              )
            }
          />
        );
      })}
    </Cards>
  );
}

/** Orders that are over, or that a rider has. */
export function PastCards({
  orders,
  now,
  layout,
  busy,
}: {
  orders: readonly PastOrder[];
  now: number;
  layout: Layout;
  /** These are the ones from before; the right ones are on their way. */
  busy: boolean;
}) {
  const moment = useMoment();
  const Card = CARDS[layout];
  return (
    <Cards layout={layout} past aria-busy={busy} className={cn(busy && "opacity-60")}>
      {orders.map((order) => (
        <Card
          key={order.id}
          order={order}
          now={now}
          time={{ text: moment(order.changedAt, now), tone: "calm" }}
        />
      ))}
    </Cards>
  );
}

/** Where the cards go. On a tablet lying down, six rows or two rows of three are in sight at once. */
function Cards({
  layout,
  past = false,
  className,
  ...props
}: { layout: Layout; past?: boolean } & ComponentProps<"ul">) {
  return (
    <ul
      {...props}
      data-layout={layout}
      className={cn(
        layout === "list"
          ? "space-y-2.5 [--row:clamp(5.3rem,calc((100dvh-16rem)/6),5.9rem)]"
          : "grid gap-3 @min-[36rem]/page:auto-rows-[minmax(var(--tile),auto)] @min-[36rem]/page:grid-cols-2 @min-[54rem]/page:grid-cols-3 @min-[80rem]/page:grid-cols-4",
        layout === "grid" &&
          (past ? "[--tile:14.25rem]" : "[--tile:clamp(17rem,calc((100dvh-14rem)/2),18.25rem)]"),
        className,
      )}
    />
  );
}

const PAID_ONLINE = ["paidOnline", "text-good"] as const;
const MONEY: Record<MoneyState, readonly [Key, string]> = {
  paid: ["paidState", "text-good"],
  partly: ["partlyRefunded", "text-info"],
  refunded: ["refundedStamp", "text-info"],
  unpaid: ["unpaid", "text-warn"],
  void: ["notPaid", "text-muted-foreground"],
  unknown: ["payAtCounter", "text-muted-foreground"],
};

/** What a card says about its order. The kitchen is told nothing about money or the customer. */
function useSays({ order, now }: CardProps) {
  const { t, tn, lang } = useI18n();
  const { branchId: here } = useDesk();
  const orderName = useOrderName(true);
  const branchLabel = useBranchLabel();
  const modeLabel = useModeLabel();
  const moment = useMoment();
  const stationNames = useStations();
  const { desk, mode, round, collectAt } = order;
  const part = stationNames(readyPart(order));
  const state = moneyOf(order);
  const online = mode === "pickup" || mode === "delivery";
  const [paid, look] = online && state === "paid" ? PAID_ONLINE : MONEY[state];
  return {
    name: orderName(order),
    kind: modeLabel(mode),
    /** For whoever looks at the whole café: each branch may have an A03 and a P052. */
    branch: here === null && order.branchId ? branchLabel(order.branchId) : null,
    /** Most have one, so only the next ones say so. */
    round: round !== null && round > 1 ? tn("round", round) : null,
    bookedFor: order.when === "scheduled" && collectAt !== null ? moment(collectAt, now) : null,
    /** What can be brought to the table already. */
    part: part && tn("stationsReady", part.charAt(0).toUpperCase() + part.slice(1)),
    customer: desk && t(desk.guest ? "guestLabel" : "memberLabel"),
    money: desk && { total: rm(desk.total), paid: t(paid), look },
    list: (...parts: (string | null | false)[]) =>
      parts.filter(Boolean).join(lang === "zh" ? "，" : ", "),
  };
}

const look = ({ time, over }: CardProps) =>
  cn(
    card,
    "relative",
    time.tone === "urgent" && "border-alert/35 bg-alert-soft",
    over && "opacity-60",
  );
/** The whole card opens the details; its button stands above that. */
const wholeCard =
  "outline-hidden after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring data-[status=active]:after:bg-foreground/5 scroll-mt-16 fits:scroll-mt-48";

/** One line per order, with everything in columns. On a phone it is a small card. */
function Row(props: CardProps) {
  const { order, time, later = false, action } = props;
  const { name, kind, branch, round, bookedFor, part, customer, money, list } = useSays(props);
  const { t, tn } = useI18n();
  const atTable = order.mode === "dinein";
  const about = list(
    branch,
    atTable ? (round ?? kind) : bookedFor && tn("collectAt", bookedFor),
    atTable && customer,
  );
  return (
    <li
      data-testid="staff-order"
      data-card={order.id}
      className={cn(
        look(props),
        "grid grid-cols-[1.9rem_minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-2 p-3.5 [grid-template-areas:'icon_who_who_pill'_'icon_items_items_items'_'money_money_action_action'_'time_time_action_action'] @min-[36rem]/page:grid-cols-[1.9rem_minmax(0,1fr)_minmax(0,1.3fr)_9.75rem] @min-[36rem]/page:gap-y-2.5 @min-[36rem]/page:[grid-template-areas:'icon_who_items_state'_'icon_money_items_action'] @min-[54rem]/page:min-h-(--row) @min-[54rem]/page:gap-y-0 @min-[54rem]/page:py-1.5",
        "@min-[54rem]/page:grid-cols-[1.9rem_minmax(9.25rem,16.6fr)_minmax(0,29.3fr)_minmax(5.9rem,12.3fr)_minmax(9.6rem,17.1fr)_8.6rem_1.1rem] @min-[62rem]/page:grid-cols-[1.9rem_minmax(9.25rem,16.6fr)_minmax(0,29.3fr)_minmax(5.9rem,12.3fr)_minmax(9.6rem,17.1fr)_9rem_1.1rem]",
        money
          ? "@min-[54rem]/page:[grid-template-areas:'icon_who_items_money_state_action_more']"
          : "@min-[54rem]/page:[grid-template-areas:'icon_who_items_items_state_action_more']",
        action === undefined &&
          (money
            ? "@min-[54rem]/page:[grid-template-areas:'icon_who_items_money_state_state_more']"
            : "@min-[54rem]/page:[grid-template-areas:'icon_who_items_items_state_state_more']"),
      )}
    >
      <StaffModeIcon
        mode={order.mode}
        className="mt-0.5 size-6.5 self-start justify-self-center [grid-area:icon] @min-[36rem]/page:mt-0 @min-[36rem]/page:self-center"
      />
      <OrderLink
        id={order.id}
        className={cn(wholeCard, "min-w-0 text-[0.87rem] leading-[1.18rem] [grid-area:who]")}
      >
        <span className="block text-[1.18rem] leading-[1.45rem] font-extrabold break-words">
          {name}
        </span>
        {about && <span className="block text-muted-foreground">{about}</span>}
        <span className="block text-muted-foreground">
          {list(`#${order.orderNo}`, !atTable && customer)}
        </span>
      </OrderLink>
      <div className="flex min-w-0 items-center gap-2 [grid-area:items]">
        <Items lines={order.lines} room={2} options={!money && "beside"} className="flex-1" />
        {part && (
          <Tag icon={Check} look="good">
            {part}
          </Tag>
        )}
        {order.remarks && (
          <Tag icon={StickyNote} look="note">
            <span className="sr-only @min-[62rem]/page:not-sr-only">{t("hasNote")}</span>
          </Tag>
        )}
      </div>
      {money && (
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 leading-tight [grid-area:money] @min-[54rem]/page:block">
          <span className="block text-[1.12rem] font-extrabold whitespace-nowrap">
            {money.total}
          </span>
          <span className={cn("block text-[0.88rem] font-bold", money.look)}>{money.paid}</span>
        </p>
      )}
      <div className="contents [grid-area:state] @min-[36rem]/page:flex @min-[36rem]/page:flex-col @min-[36rem]/page:items-start @min-[36rem]/page:gap-1.5">
        <StatePill
          order={order}
          later={later}
          className="h-6.5 text-[0.87rem] @max-[36rem]/page:self-start @max-[36rem]/page:justify-self-end @max-[36rem]/page:[grid-area:pill]"
        />
        <Time {...time} className="@max-[36rem]/page:[grid-area:time]" />
      </div>
      {action !== undefined && (
        <div className="flex min-w-36 justify-center self-center [grid-area:action] @min-[36rem]/page:min-w-0">
          {action}
        </div>
      )}
      <ChevronRight
        aria-hidden="true"
        className="hidden size-4.5 text-muted-foreground [grid-area:more] @min-[54rem]/page:block"
      />
    </li>
  );
}

/** A card of its own for every order. All in a grid are as high as each other, with their buttons in line. */
function Tile(props: CardProps) {
  const { order, time, later = false, action } = props;
  const { name, branch, round, bookedFor, part, money } = useSays(props);
  const { t } = useI18n();
  const line = time.tone === "urgent" ? "border-alert/20" : "border-line";
  return (
    <li
      data-testid="staff-order"
      data-card={order.id}
      className={cn(
        look(props),
        "@container/tile flex flex-col px-4 pt-3.5 pb-4 short:pt-3 short:pb-3.5",
      )}
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 @min-[18.5rem]/tile:gap-x-2.5">
        <StaffModeIcon mode={order.mode} className="size-5.5 @min-[18.5rem]/tile:size-6" />
        <OrderLink id={order.id} className={cn(wholeCard, "flex min-w-0 items-center gap-1")}>
          <span className="min-w-0 text-[1.08rem] leading-7 font-extrabold break-words @min-[18.5rem]/tile:text-[1.15rem]">
            {name}
          </span>
          <ChevronRight
            aria-hidden="true"
            className="hidden size-4.5 shrink-0 text-muted-foreground @min-[18.5rem]/tile:block"
          />
        </OrderLink>
        <StatePill order={order} later={later} className="h-6.5 text-[0.87rem]" />
        <p className="col-span-full mt-0.5 flex min-h-6 flex-wrap items-center justify-between gap-x-2 @min-[18.5rem]/tile:col-start-2">
          <span className="text-[0.86rem] text-muted-foreground @min-[18.5rem]/tile:text-[0.89rem]">
            #{order.orderNo}
          </span>
          <Time {...time} className="text-[0.86rem] @min-[18.5rem]/tile:text-[0.9rem]" />
        </p>
      </div>
      <div
        className={cn(
          "mt-2.5 flex flex-1 items-start gap-2 border-t py-2.5 short:mt-2 short:py-2",
          line,
        )}
      >
        <Items
          lines={order.lines}
          room={money ? 3 : 4.45}
          options={!money && "below"}
          className="flex-1"
        />
        <div className="flex shrink-0 flex-col items-end gap-1.5 empty:hidden">
          {branch && <Tag>{branch}</Tag>}
          {round && <Tag>{round}</Tag>}
          {bookedFor && <Tag icon={CalendarClock}>{bookedFor}</Tag>}
          {part && (
            <Tag icon={Check} look="good">
              {part}
            </Tag>
          )}
          {order.remarks && (
            <Tag icon={StickyNote} look="note">
              {t("hasNote")}
            </Tag>
          )}
        </div>
      </div>
      {money && (
        <p
          className={cn(
            "flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-2 leading-snug short:pt-1.5",
            line,
          )}
        >
          <span className="text-[1.25rem] font-extrabold tracking-tight">{money.total}</span>
          <span className={cn("text-[0.93rem] font-bold", money.look)}>{money.paid}</span>
        </p>
      )}
      {action !== undefined && (
        <div className="mt-2.5 flex min-h-11.5 items-center justify-center short:mt-2">
          {action}
        </div>
      )}
    </li>
  );
}
const CARDS = { list: Row, grid: Tile } satisfies Record<Layout, unknown>;

function Time({ text, tone, className }: CardProps["time"] & { className?: string }) {
  return (
    <span
      data-testid="order-pace"
      className={cn(
        "flex items-center gap-1.5 text-[0.9rem] leading-tight",
        TONES[tone].text,
        tone !== "calm" && "font-bold",
        className,
      )}
    >
      <PaceIcon tone={tone} className="size-4.5" />
      {text}
    </span>
  );
}

/** "note": the customer wrote something. "good": some of it is ready. */
const TAG_LOOKS = {
  plain: "bg-busy-soft text-busy",
  note: "bg-warn-soft text-warn",
  good: "bg-good-soft text-good",
};
/** Something worth knowing before the order is opened. */
function Tag({
  icon: Icon,
  look = "plain",
  children,
}: {
  icon?: LucideIcon;
  look?: keyof typeof TAG_LOOKS;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[0.82rem] font-bold whitespace-nowrap",
        TAG_LOOKS[look],
      )}
    >
      {Icon && <Icon aria-hidden="true" className="size-4 shrink-0" />}
      {children}
    </span>
  );
}

/** What each takes of the room there is, in rows of one dish. */
const ROOM = { dish: 1, options: 0.53, more: 0.87 };
/** How many of them there is room for, when the last row has to say how many more there are. */
function fitting(sizes: readonly number[], room: number): number {
  let used = 0;
  const at = sizes.findIndex((size, index) => {
    const rest = index === sizes.length - 1 ? 0 : ROOM.more;
    if (used + size + rest > room) return true;
    used += size;
    return false;
  });
  return at < 0 ? sizes.length : Math.max(at, 1);
}

/** The first dishes of an order, and how many more there are. */
function Items({
  lines,
  room,
  options = false,
  className,
}: {
  lines: OpenOrder["lines"];
  /** For how many dishes there is room, if there is nothing else to say. */
  room: number;
  /** Also how they are wanted, for those who make them. */
  options?: "beside" | "below" | false;
  className?: string;
}) {
  const { tn } = useI18n();
  const lineText = useLineText();
  const dishes = lines.map((line) => ({ ...line, ...lineText(line) }));
  const shown = fitting(
    dishes.map((dish) => ROOM.dish + (options === "below" && dish.options ? ROOM.options : 0)),
    room,
  );
  return (
    <ul className={cn("min-w-0 space-y-1.5 short:space-y-1", className)}>
      {dishes.slice(0, shown).map((dish) => (
        <li key={dish.key} className="flex min-w-0 gap-2.5">
          <span className="flex h-6 min-w-8.5 shrink-0 items-center justify-center rounded-md bg-busy-soft px-1 text-[0.87rem] font-extrabold">
            {dish.qty}×
          </span>
          <span
            className={cn(
              "min-w-0 text-[0.96rem] leading-6",
              dishes.length === 1 ? "line-clamp-2" : "truncate",
              options === "below" && "whitespace-normal",
            )}
          >
            <span className={cn(options === "below" && "block truncate")}>{dish.name}</span>
            {options && dish.options && (
              <span
                className={cn(
                  "text-[0.85rem] text-muted-foreground",
                  options === "below" ? "block truncate leading-4" : "ml-2",
                )}
              >
                {dish.options}
              </span>
            )}
          </span>
        </li>
      ))}
      {dishes.length > shown && (
        <li className="pl-11 text-[0.93rem] leading-5 text-muted-foreground">
          {tn("moreDishes", dishes.length - shown)}
        </li>
      )}
    </ul>
  );
}
