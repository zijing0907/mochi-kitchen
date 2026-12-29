import { useState } from "react";
import { toast } from "sonner";

import { BottomSheet } from "@/components/BottomSheet";
import { defaultChoices, lineKey, unitPrice, type Choices } from "@/lib/cart";
import { useI18n } from "@/lib/i18n";
import type { Dish } from "@/lib/menu";
import { money } from "@/lib/pickup";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Pick ice, sugar and add-ons for a dish, then add that combination to the cart. */
export function OptionSheet({ dish, onClose }: { dish: Dish | null; onClose: () => void }) {
  const { pick } = useI18n();
  return (
    <BottomSheet open={dish !== null} onClose={onClose} title={dish ? pick(dish.name) : ""}>
      {dish && <Options key={dish.id} dish={dish} onClose={onClose} />}
    </BottomSheet>
  );
}

function Options({ dish, onClose }: { dish: Dish; onClose: () => void }) {
  const { t, pick } = useI18n();
  const { add } = useStore();
  const [choices, setChoices] = useState<Choices>(() => defaultChoices(dish));

  const confirm = () => {
    add(lineKey(dish.id, choices));
    toast.success(t("added"));
    onClose();
  };

  return (
    <>
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
          <img src={dish.image} alt="" className="h-16 w-16 rounded-md object-cover" />
          <p className="text-xs leading-4 text-muted-foreground">{pick(dish.desc)}</p>
        </div>
        {(dish.options ?? []).map((group) => (
          <div key={group.id} role="radiogroup" aria-label={pick(group.name)} className="mt-4">
            <p className="text-xs font-bold">{pick(group.name)}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {group.choices.map((c) => {
                const on = choices[group.id] === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setChoices((prev) => ({ ...prev, [group.id]: c.id }))}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-xs",
                      on
                        ? "border-primary bg-secondary font-bold text-ink"
                        : "border-border text-foreground/80",
                    )}
                  >
                    {pick(c.name)}
                    {c.extra > 0 && <span className="ml-1 text-primary">+RM {money(c.extra)}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border px-4 py-3">
        <p className="font-extrabold">
          <span className="text-xs">RM </span>
          <span className="text-2xl" data-testid="option-price">
            {money(unitPrice(dish, choices))}
          </span>
        </p>
        <button
          type="button"
          onClick={confirm}
          className="rounded-full bg-primary px-6 py-2.5 text-sm font-bold text-primary-foreground"
        >
          {t("addToCart")}
        </button>
      </div>
    </>
  );
}
