import { useI18n } from "@/lib/i18n";
import { totalsOf, type AtStation, type Kind, type Ticket } from "@/lib/kitchen";
import { STATION_NAMES } from "@/lib/staff-label";

import type { KitchenWords } from "./words";

/** Everything there is still to make, put together, so that the same things can be made at once. */
export function TotalsView({
  tickets,
  station,
  size,
  words,
}: {
  tickets: readonly Ticket[];
  station: AtStation;
  size: number;
  words: KitchenWords;
}) {
  const { t } = useI18n();
  const kindText = ({ options, note }: Kind) =>
    [options || t("regularKind"), note && `“${note}”`].filter(Boolean).join(" · ");
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-[0.5em]" style={{ fontSize: `${size}em` }}>
      <div className="grid grid-cols-3 items-start gap-[0.56em]">
        {totalsOf(tickets, station, words.line).map(({ station: which, dishes }) => (
          <section key={which} aria-label={t(STATION_NAMES[which])} className="bg-card">
            <h2 className="border-b-2 border-foreground px-[0.62em] py-[0.42em] text-[1.4em] leading-tight font-bold">
              {t(STATION_NAMES[which])}
            </h2>
            {dishes.length === 0 && (
              <p className="px-[0.65em] py-[0.8em] text-[1.3em] font-medium text-muted-foreground">
                {t("nothingAtStation")}
              </p>
            )}
            <ul>
              {dishes.map(({ name, qty, kinds }) => (
                <li
                  key={name}
                  data-testid="total"
                  className="flex min-h-[3.9em] items-center justify-between gap-[1em] border-b border-line px-[0.86em] py-[0.7em] last:border-0"
                >
                  <div className="min-w-0">
                    <h3 className="text-[1.48em] leading-[1.25] font-bold break-words">{name}</h3>
                    {(kinds.length > 1 || kinds[0]?.options || kinds[0]?.note) &&
                      kinds.map((kind) => (
                        <p
                          key={kindText(kind)}
                          className="text-[1.26em] leading-[1.35] font-medium break-words"
                        >
                          {kind.qty} × {kindText(kind)}
                        </p>
                      ))}
                  </div>
                  <strong className="shrink-0 text-[2.4em] leading-none font-extrabold tabular-nums">
                    {qty}
                  </strong>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
