import {
  ArrowDownWideNarrow,
  ChevronDown,
  LayoutGrid,
  List,
  ListFilter,
  Search,
  X,
  type LucideIcon,
} from "lucide-react";
import { Fragment, useEffect, useRef, type Ref } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n, type Key } from "@/lib/i18n";
import { useModeLabel } from "@/lib/staff-label";
import {
  sortOf,
  sortsFor,
  TABS,
  TYPED_MAX,
  type Listed,
  type Sort,
  type Tab,
} from "@/lib/staff-list";
import { SHOWN_MODES, type ShownMode } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import { HandoverLink } from "./HandoverLink";
import { NewOrderLink } from "./NewOrderLink";
import { SoundButton } from "./OrderSound";
import { field, menu, menuItem } from "./styles";
import { TabButton } from "./TabButton";
import type { Layout } from "./use-layout";

const TAB_NAMES: Record<Tab, Key> = {
  active: "tabActive",
  new: "newOrder",
  preparing: "preparing",
  ready: "readyState",
  scheduled: "scheduled",
  history: "tabHistory",
};
const SORT_NAMES: Record<Sort, Key> = {
  urgent: "sortUrgent",
  oldest: "sortOldest",
  newest: "sortNewest",
};
const LAYOUTS: Record<Layout, { name: Key; icon: LucideIcon }> = {
  list: { name: "listView", icon: List },
  grid: { name: "gridView", icon: LayoutGrid },
};

/**
 * The orders page's title and everything that decides what it shows. It stays on top while the orders
 * scroll; on a phone or a low screen only the tabs do. In a wide place it has two rows, as the parts are written here;
 * where there is less room `order` puts the layouts in the first row, or everything on three.
 */
export function OrdersBar({
  ref,
  listed,
  typed,
  counts,
  withHistory,
  layout,
  onType,
  onList,
  onLayout,
}: {
  ref: Ref<HTMLDivElement>;
  listed: Listed;
  typed: string;
  /** null until they are known. */
  counts: Record<Exclude<Tab, "history">, number> | null;
  /** The kitchen has nothing to do with what is over. */
  withHistory: boolean;
  layout: Layout;
  onType: (typed: string) => void;
  onList: (next: Partial<Listed>) => void;
  onLayout: (layout: Layout) => void;
}) {
  const { t } = useI18n();
  const modeLabel = useModeLabel();
  const tab: Tab = listed.state ?? "active";
  const openTab = (next: Tab) => {
    const over = [tab, next].filter((one) => one === "history").length === 1;
    onList({
      state: next === "active" ? undefined : next,
      // What is over has an order of its own.
      ...(over && { sort: undefined }),
    });
  };
  return (
    <div
      ref={ref}
      data-testid="orders-bar"
      className="sticky -top-[7.25rem] z-20 -mx-3 bg-background px-3 md:-mx-4.5 md:px-4.5 @min-[54rem]/page:-top-15 fits:top-0!"
    >
      <div className="flex flex-wrap items-center gap-x-2.5 border-b border-line">
        <h1 className="order-1 mt-3 min-w-0 flex-1 truncate text-[1.6rem] leading-tight font-extrabold tracking-tight md:text-[1.85rem] @min-[54rem]/page:order-none @min-[54rem]/page:mt-3.5">
          {t("tabOrders")}
        </h1>
        <SearchField
          typed={typed}
          onType={onType}
          className="order-5 mt-2.5 min-w-0 flex-1 @min-[54rem]/page:order-none @min-[54rem]/page:mt-3.5 @min-[54rem]/page:w-56 @min-[54rem]/page:flex-none @min-[62rem]/page:w-74"
        />
        <Picker<ShownMode | "all">
          name={t("orderType")}
          icon={ListFilter}
          value={listed.show ?? "all"}
          usual="all"
          options={["all", ...SHOWN_MODES]}
          label={(mode) => (mode === "all" ? t("allTypes") : modeLabel(mode))}
          onPick={(mode) => onList({ show: mode === "all" ? undefined : mode })}
          className="order-6 mt-2.5 @min-[54rem]/page:order-none @min-[54rem]/page:mt-3.5"
        />
        <SoundButton
          small
          className="order-2 mt-3 @min-[54rem]/page:order-none @min-[54rem]/page:mt-3.5"
        />
        <HandoverLink className="order-2 mt-3 @min-[54rem]/page:order-none @min-[54rem]/page:mt-3.5" />
        <NewOrderLink className="order-2 mt-3 @min-[54rem]/page:order-none @min-[54rem]/page:mt-3.5" />
        <span aria-hidden="true" className="order-4 basis-full @min-[54rem]/page:order-1" />
        <Tabs
          tab={tab}
          counts={counts}
          withHistory={withHistory}
          onOpen={openTab}
          className="order-8 mt-1.5 -mb-px basis-full @min-[54rem]/page:order-1 @min-[54rem]/page:mt-4 @min-[54rem]/page:flex-1 @min-[54rem]/page:basis-0"
        />
        <Picker<Sort>
          name={t("sortBy")}
          icon={ArrowDownWideNarrow}
          value={sortOf(listed)}
          usual={sortsFor(listed.state)[0]!}
          options={sortsFor(listed.state)}
          label={(sort) => t(SORT_NAMES[sort])}
          onPick={(sort) => onList({ sort: sort === sortsFor(listed.state)[0] ? undefined : sort })}
          plain
          className="order-7 mt-2.5 @min-[54rem]/page:order-1 @min-[54rem]/page:mt-3.5"
        />
        <div
          role="group"
          aria-label={t("layoutLabel")}
          className="order-3 mt-3 flex h-11.5 shrink-0 rounded-xl border border-line bg-card @min-[54rem]/page:order-none @min-[54rem]/page:mt-3.5 @min-[62rem]/page:order-2"
        >
          {(["list", "grid"] as const).map((one) => {
            const { name, icon: Icon } = LAYOUTS[one];
            return (
              <button
                key={one}
                type="button"
                aria-label={t(name)}
                title={t(name)}
                aria-pressed={layout === one}
                onClick={() => onLayout(one)}
                className="relative flex w-11.5 items-center justify-center rounded-xl outline-hidden before:absolute before:inset-[0.2rem] before:rounded-[0.6rem] focus-visible:ring-2 focus-visible:ring-ring aria-pressed:before:bg-secondary"
              >
                <Icon aria-hidden="true" className="relative size-5.5" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function SearchField({
  typed,
  onType,
  className,
}: {
  typed: string;
  onType: (typed: string) => void;
  className?: string;
}) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div role="search" className={cn("relative", className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground"
      />
      <input
        ref={input}
        type="search"
        aria-label={t("findOrder")}
        placeholder={t("findOrder")}
        value={typed}
        onChange={(event) => onType(event.target.value)}
        maxLength={TYPED_MAX}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        enterKeyHint="search"
        className={cn(
          field,
          "border-border bg-card pr-3 pl-10.5 text-base placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden",
          typed && "pr-11.5",
        )}
      />
      {typed && (
        <button
          type="button"
          aria-label={t("helpClear")}
          onClick={() => {
            onType("");
            input.current?.focus();
          }}
          className="absolute inset-y-0 right-0 flex w-11.5 items-center justify-center rounded-xl text-muted-foreground outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      )}
    </div>
  );
}

/** One choice out of a few. Where there is little room it is only an icon, filled once it is not the usual choice. */
function Picker<T extends string>({
  name,
  icon: Icon,
  value,
  usual,
  options,
  label,
  onPick,
  plain = false,
  className,
}: {
  name: string;
  icon: LucideIcon;
  value: T;
  usual: T;
  options: readonly T[];
  label: (option: T) => string;
  onPick: (option: T) => void;
  /** Without a frame, and always with its icon. */
  plain?: boolean;
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${name}: ${label(value)}`}
        className={cn(
          "flex h-11.5 w-11.5 shrink-0 items-center justify-center gap-2 rounded-xl border border-line bg-card font-bold whitespace-nowrap outline-hidden hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary/50 @min-[36rem]/page:w-auto @min-[36rem]/page:px-4",
          plain &&
            "@min-[54rem]/page:border-transparent @min-[54rem]/page:bg-transparent @min-[54rem]/page:px-2",
          value !== usual && "bg-secondary @min-[36rem]/page:bg-card",
          className,
        )}
      >
        <Icon
          aria-hidden="true"
          className={cn("size-5 shrink-0", !plain && "@min-[36rem]/page:hidden")}
        />
        <span className="hidden @min-[36rem]/page:inline">{label(value)}</span>
        <ChevronDown
          aria-hidden="true"
          className="hidden size-4.5 shrink-0 @min-[36rem]/page:block"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={cn(menu, "min-w-56")}>
        <DropdownMenuRadioGroup value={value} onValueChange={(next) => onPick(next as T)}>
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option}
              value={option}
              className={cn(menuItem, "pl-9 font-semibold")}
            >
              {label(option)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Tabs({
  tab,
  counts,
  withHistory,
  onOpen,
  className,
}: {
  tab: Tab;
  counts: Record<Exclude<Tab, "history">, number> | null;
  withHistory: boolean;
  onOpen: (tab: Tab) => void;
  className?: string;
}) {
  const { t } = useI18n();
  const open = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // On a phone it can be half out of sight.
    open.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [tab]);
  return (
    <div
      role="group"
      aria-label={t("tabOrders")}
      className={cn("no-scrollbar flex min-w-0 items-stretch overflow-x-auto", className)}
    >
      {TABS.filter((one) => one !== "history" || withHistory).map((one) => {
        const count = one === "history" ? undefined : counts?.[one];
        return (
          <Fragment key={one}>
            {one === "scheduled" && (
              <span
                aria-hidden="true"
                className="mx-1.5 h-6.5 w-px shrink-0 self-center bg-line @min-[62rem]/page:mx-3"
              />
            )}
            <TabButton
              ref={one === tab ? open : undefined}
              open={one === tab}
              // What is booked is nothing to do yet, so none of it is not worth a number.
              count={one === "scheduled" ? count || undefined : count}
              onClick={() => onOpen(one)}
              className="@min-[62rem]/page:px-3.5"
            >
              {t(TAB_NAMES[one])}
            </TabButton>
          </Fragment>
        );
      })}
    </div>
  );
}
