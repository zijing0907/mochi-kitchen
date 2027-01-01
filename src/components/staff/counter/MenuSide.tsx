import { Link } from "@tanstack/react-router";
import { ReceiptText } from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";

import { dishCount } from "@/lib/cart";
import { popularDishes, searchDishes } from "@/lib/counter";
import { useI18n } from "@/lib/i18n";
import { allDishes, categories, type Dish } from "@/lib/menu";
import { rm } from "@/lib/pickup";
import { useTill } from "@/lib/till";
import { cn } from "@/lib/utils";

import { SearchBox } from "../ListTools";
import { TabButton } from "../TabButton";

const POPULAR = "popular";
const ALL = "all";

/** Everything the branch sells, and how much of it is in the open order. `notes` stand above the dishes. */
export function MenuSide({ onPick, notes }: { onPick: (dish: Dish) => void; notes?: ReactNode }) {
  const { t, pick } = useI18n();
  const { order, info } = useTill();
  const [tab, setTab] = useState(POPULAR);
  const [typed, setTyped] = useState("");
  const searching = typed.trim() !== "";
  const tabs = [
    { id: POPULAR, name: t("menuPopular") },
    { id: ALL, name: t("menuAll") },
    ...categories.map(({ id, name }) => ({ id, name: pick(name) })),
  ];
  const dishes = searching
    ? searchDishes(typed)
    : tab === POPULAR
      ? popularDishes(info?.popular ?? [])
      : tab === ALL
        ? allDishes
        : (categories.find(({ id }) => id === tab)?.dishes ?? []);
  return (
    <section aria-label={t("cashier")} className="flex min-h-0 min-w-0 flex-col @container/menu">
      <div className="z-10 shrink-0 bg-background stacked:sticky stacked:top-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-3">
          <h1 className="mr-1 text-[1.6rem] leading-tight font-extrabold tracking-tight md:text-[1.95rem]">
            {t("cashier")}
          </h1>
          <div className="flex min-w-[min(100%,19rem)] flex-1 items-center gap-2.5">
            <SearchBox label={t("searchMenu")} value={typed} onChange={setTyped} />
            <Link
              to="/staff/cashier/bills"
              className="flex h-11.5 shrink-0 items-center gap-2 rounded-xl border border-[oklch(0.83_0.018_48)] bg-card px-3.5 font-bold outline-hidden hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ReceiptText aria-hidden="true" className="size-5" />
              {t("findBill")}
            </Link>
          </div>
        </div>
        <div
          role="group"
          aria-label={t("menuParts")}
          className="no-scrollbar mt-1 flex gap-0.5 overflow-x-auto border-b border-line"
        >
          {tabs.map(({ id, name }) => (
            <TabButton
              key={id}
              open={!searching && tab === id}
              count={undefined}
              onClick={() => {
                setTyped("");
                setTab(id);
              }}
            >
              {name}
            </TabButton>
          ))}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col pt-3 pb-4 till:overflow-y-auto">
        {notes}
        {dishes.length === 0 ? (
          <p role="status" className="px-6 pt-12 text-center text-muted-foreground">
            {t("noDishFound")}
          </p>
        ) : (
          <ul
            style={{ "--n": dishes.length } as CSSProperties}
            // As high as there is room for, so a screenful needs no scrolling, but no higher than looks right.
            className="grid max-h-[calc(round(up,var(--n)/var(--cols),1)*15rem)] shrink-0 grow auto-rows-[minmax(11.4rem,1fr)] grid-cols-[repeat(var(--cols),minmax(0,1fr))] gap-2.5 [--cols:2] @min-[27rem]/menu:[--cols:3] @min-[46rem]/menu:[--cols:4] @min-[66rem]/menu:[--cols:5]"
          >
            {dishes.map((dish) => (
              <DishCard
                key={dish.id}
                dish={dish}
                count={dishCount(order.lines, dish.id)}
                soldOut={info?.unsold.includes(dish.id) ?? false}
                onPick={() => onPick(dish)}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function DishCard({
  dish,
  count,
  soldOut,
  onPick,
}: {
  dish: Dish;
  count: number;
  soldOut: boolean;
  onPick: () => void;
}) {
  const { t, tn, pick } = useI18n();
  return (
    <li className="min-w-0">
      <button
        type="button"
        disabled={soldOut}
        onClick={onPick}
        className={cn(
          "relative flex h-full w-full touch-manipulation flex-col overflow-hidden rounded-[0.8rem] border border-line bg-card text-left outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 active:brightness-96",
          count > 0 && "border-primary shadow-[inset_0_0_0_1px_var(--primary)]",
        )}
      >
        <img
          src={dish.image}
          alt=""
          className={cn(
            // Takes what its row leaves, instead of making the row as high as itself.
            "min-h-0 w-full grow basis-0 object-cover",
            soldOut && "opacity-40 grayscale",
            // Its frame is as thick as the shadow, which a picture would cover.
            count > 0 && "mx-px mt-px w-[calc(100%-2px)] rounded-t-[0.7rem]",
          )}
        />
        <span className={cn("shrink-0 px-3 pt-2 pb-2.5 leading-tight", soldOut && "opacity-60")}>
          <span className="block font-extrabold tracking-tight text-pretty">{pick(dish.name)}</span>
          <span className="mt-0.5 block font-semibold text-muted-foreground">{rm(dish.price)}</span>
        </span>
        {soldOut && (
          <span className="absolute top-2 left-2 rounded-full bg-busy px-3 py-1 text-sm font-bold text-card">
            {t("soldOut")}
          </span>
        )}
        {count > 0 && (
          <span className="absolute top-2 right-2 flex h-7.5 min-w-7.5 items-center justify-center rounded-full border-2 border-card bg-primary px-1.5 font-extrabold text-primary-foreground tabular-nums">
            <span aria-hidden="true">{count}</span>
            <span className="sr-only">, {tn("inOrder", count)}</span>
          </span>
        )}
      </button>
    </li>
  );
}
