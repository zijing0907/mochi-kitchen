import { useState } from "react";

import { defaultChoices, lineKey, unitPrice } from "@/lib/cart";
import { useI18n } from "@/lib/i18n";
import type { Dish } from "@/lib/menu";
import { rm } from "@/lib/pickup";
import { cn } from "@/lib/utils";

import { CounterDialog, goButton, pick as pickClass } from "./dialog";
import { Stepper } from "./Stepper";

/** How a dish is wanted, and how many of it. With `had`, a line that is in the order already is changed. */
export function DishDialog({
  dish,
  had,
  onDone,
  onClose,
}: {
  dish: Dish;
  had?: { choices: Record<string, string>; qty: number } | undefined;
  onDone: (key: string, qty: number) => void;
  onClose: () => void;
}) {
  const { t, tn, pick } = useI18n();
  const [choices, setChoices] = useState(had?.choices ?? defaultChoices(dish));
  const [qty, setQty] = useState(had?.qty ?? 1);
  const price = unitPrice(dish, choices);
  return (
    <CounterDialog
      wide
      title={pick(dish.name)}
      note={rm(dish.price)}
      picture={
        <img src={dish.image} alt="" className="h-20 w-23 shrink-0 rounded-[0.8rem] object-cover" />
      }
      onClose={onClose}
    >
      {dish.options?.map((group) => (
        <div key={group.id} role="radiogroup" aria-label={pick(group.name)} className="mt-4">
          <h3 aria-hidden="true" className="mb-2 text-[1.06rem] font-extrabold">
            {pick(group.name)}
          </h3>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(7.2rem,1fr))] gap-2.5">
            {group.choices.map(({ id, name, extra }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={choices[group.id] === id}
                onClick={() => setChoices((now) => ({ ...now, [group.id]: id }))}
                className={cn(
                  pickClass,
                  "flex min-h-12.5 flex-col items-center justify-center px-2 py-1.5 text-center leading-tight font-semibold aria-checked:font-extrabold",
                )}
              >
                {pick(name)}
                {extra > 0 && <span className="text-sm">+{rm(extra)}</span>}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="mt-6 grid grid-cols-[9rem_minmax(0,1fr)] gap-3 max-sm:mt-auto max-sm:pt-5">
        <Stepper name={t("howMany")} qty={qty} onChange={setQty} className="h-14" />
        <button
          type="button"
          onClick={() => onDone(lineKey(dish.id, choices), qty)}
          className={goButton}
        >
          {tn(had ? "updateOrder" : "addToOrder", rm(price * qty))}
        </button>
      </div>
    </CounterDialog>
  );
}
