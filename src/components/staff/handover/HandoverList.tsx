import { useEffect, useRef } from "react";

import { HANDOVER_MODES, type Group, type HandoverMode, type Listed } from "@/lib/handover";
import { useI18n, type Key } from "@/lib/i18n";
import { useModeLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { MODE_ICONS } from "../icons";
import { TabButton } from "../TabButton";
import { plainButton } from "../styles";
import { SignText } from "./parts";
import { numberOf, useWords } from "./use-words";

const GROUP_NAMES: Record<Group, Key> = {
  attention: "needsAttention",
  ready: "readyState",
  kitchen: "inKitchen",
  out: "outForDelivery",
  scheduled: "scheduled",
};

/** The branch's pickups and deliveries in their groups, whoever waits longest first. */
export function HandoverList({
  list: { groups, counts },
  show,
  searching,
  selected,
  now,
  onShow,
  onPick,
  onAll,
}: {
  list: Listed;
  show: HandoverMode | undefined;
  searching: boolean;
  /** The order that is open next to the list. */
  selected: string | null;
  now: number;
  onShow: (show: HandoverMode | undefined) => void;
  onPick: (orderId: string) => void;
  /** Forgets what was typed. */
  onAll: () => void;
}) {
  const { t } = useI18n();
  const modeLabel = useModeLabel();
  const words = useWords();
  const open = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // One that was scanned or typed in may be further down.
    open.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);
  return (
    <>
      <div
        role="group"
        aria-label={t("handoverPage")}
        className="-mt-3 flex shrink-0 border-b border-line md:-mt-4"
      >
        {[undefined, ...HANDOVER_MODES].map((mode) => (
          <TabButton
            key={mode ?? "all"}
            open={show === mode}
            count={undefined}
            onClick={() => onShow(mode)}
            className="h-14.5 grow justify-center px-1 pt-2 text-[1.08rem] font-semibold short:h-13"
          >
            <span>
              {mode ? modeLabel(mode) : t("menuAll")}{" "}
              <span data-testid={`handover-count-${mode ?? "all"}`} className="tabular-nums">
                {counts[mode ?? "all"]}
              </span>
            </span>
          </TabButton>
        ))}
      </div>
      <div
        data-testid="handover-list"
        className="-mx-1 overscroll-contain px-1 pb-2 panels:min-h-0 panels:flex-1 panels:overflow-y-auto"
      >
        {groups.length === 0 && (
          <div className="flex flex-col items-center gap-5 px-4 py-14 text-center text-muted-foreground">
            <p>{t(searching ? "noneFound" : "noHandover")}</p>
            {searching && (
              <button type="button" onClick={onAll} className={cn(plainButton, "text-foreground")}>
                {t("showAllOrders")}
              </button>
            )}
          </div>
        )}
        {groups.map(({ group, rows }) => (
          <section key={group} aria-label={t(GROUP_NAMES[group])}>
            <h2 className="flex h-10 items-center gap-1 px-3 pt-2 font-bold text-muted-foreground short:h-9">
              {t(GROUP_NAMES[group])} <span className="tabular-nums">{rows.length}</span>
            </h2>
            <ul>
              {rows.map(({ order, sign, tone }) => {
                const Icon = MODE_ICONS[order.mode];
                const isOpen = order.id === selected;
                return (
                  <li
                    key={order.id}
                    className={cn("border-b border-line", isOpen && "border-transparent")}
                  >
                    <button
                      ref={isOpen ? open : undefined}
                      type="button"
                      data-testid="handover-row"
                      aria-current={isOpen || undefined}
                      onClick={() => onPick(order.id)}
                      className="flex h-15.75 w-full items-center gap-3.5 rounded-[0.8rem] px-3 text-left outline-hidden hover:bg-secondary/25 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current=true]:bg-[oklch(0.959_0.02_50)] aria-[current=true]:shadow-[inset_0_0_0_2px_var(--primary)] short:h-13.5"
                    >
                      <Icon
                        aria-label={modeLabel(order.mode)}
                        strokeWidth={1.9}
                        className="size-5.5 shrink-0"
                      />
                      <span className="flex min-w-0 items-baseline gap-2.5">
                        <span className="text-xl font-extrabold tracking-tight">
                          {numberOf(order)}
                        </span>
                        <span className="truncate text-[1.08rem] font-semibold">{order.name}</span>
                      </span>
                      <SignText tone={tone}>{words.sign(sign, now)}</SignText>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
