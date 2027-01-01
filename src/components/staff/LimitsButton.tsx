import { useServerFn } from "@tanstack/react-start";
import { Timer } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { useI18n } from "@/lib/i18n";
import { saveBranchLimits } from "@/lib/kitchen.functions";
import { inTime } from "@/lib/load";
import type { SaveLimitsResult } from "@/lib/staff";
import { useDesk, useOpenOrders } from "@/lib/staff-desk";
import { useBranchLabel } from "@/lib/staff-label";
import { MAX_LATE, type Limits } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import { StaffDialog } from "./dialogs";
import { field, fieldLabel, mainButton, plainButton } from "./styles";
import { useSend } from "./use-send";

/** For whoever runs a branch: after how many minutes its orders turn yellow and red, on every page. */
export function LimitsButton({ small = false }: { small?: boolean }) {
  const { t } = useI18n();
  const { can, branchId } = useDesk();
  const limits = useOpenOrders().data?.limits[branchId ?? ""];
  const [open, setOpen] = useState(false);
  if (!branchId || !limits || !can("team")) return null;
  const says = t("timeLimits");
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(plainButton, small && "size-11.5 px-0")}
        {...(small && { "aria-label": says, title: says })}
      >
        <Timer aria-hidden="true" className={small ? "size-5.5" : "size-5"} />
        {!small && says}
      </button>
      {open && (
        <LimitsDialog
          key={branchId}
          branchId={branchId}
          limits={limits}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** Whole minutes, or null for anything else. */
const minutesOf = (typed: string): number | null => {
  const minutes = /^\d{1,3}$/.test(typed.trim()) ? Number(typed) : 0;
  return minutes >= 1 && minutes <= MAX_LATE ? minutes : null;
};

function LimitsDialog({
  branchId,
  limits,
  onClose,
}: {
  branchId: string;
  limits: Limits;
  onClose: () => void;
}) {
  const { t, tn } = useI18n();
  const { refresh, recheck } = useDesk();
  const branchLabel = useBranchLabel();
  const save = useServerFn(saveBranchLimits);
  const id = useId();
  const [typed, setTyped] = useState({ warn: `${limits.warn}`, late: `${limits.late}` });
  const [busy, setBusy] = useState(false);
  const warn = minutesOf(typed.warn);
  const late = minutesOf(typed.late);
  const fits = warn !== null && late !== null && warn < late;

  const submit = useSend(async (next: Limits) => {
    setBusy(true);
    const result = await inTime(save({ data: { branchId, ...next } })).catch(
      (reason: unknown): SaveLimitsResult => {
        console.error("The time limits could not be saved", reason);
        return "failed";
      },
    );
    setBusy(false);
    if (result === "forbidden") recheck();
    if (result !== "saved")
      return void toast.error(
        t(
          !navigator.onLine
            ? "staffOffline"
            : result === "forbidden"
              ? "notAllowed"
              : "counterNoAnswer",
        ),
      );
    toast.success(t("limitsSaved"));
    onClose();
    await refresh();
  });

  return (
    <StaffDialog title={t("timeLimits")} onClose={onClose}>
      <p className="mt-1.5 leading-relaxed text-muted-foreground">
        {tn("timeLimitsHint", branchLabel(branchId))}
      </p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (fits) submit({ warn, late });
        }}
      >
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {(
            [
              ["warn", "yellowAfter", "bg-[oklch(0.82_0.15_85)]"],
              ["late", "redAfter", "bg-alert"],
            ] as const
          ).map(([which, label, dot]) => (
            <div key={which} className="min-w-0">
              <label
                htmlFor={`${id}-${which}`}
                className={cn(fieldLabel, "flex items-center gap-2")}
              >
                <span aria-hidden="true" className={cn("size-3 shrink-0 rounded-full", dot)} />
                {t(label)}
              </label>
              <div className="relative mt-1.5">
                <input
                  id={`${id}-${which}`}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={3}
                  value={typed[which]}
                  aria-invalid={!fits}
                  aria-describedby={fits ? undefined : `${id}-wrong`}
                  onChange={(event) =>
                    setTyped({ ...typed, [which]: event.target.value.replace(/\D/g, "") })
                  }
                  className={cn(field, "bg-card pr-16 pl-4 tabular-nums")}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-muted-foreground"
                >
                  {t("minutesShort")}
                </span>
              </div>
            </div>
          ))}
        </div>
        <p
          id={fits ? undefined : `${id}-wrong`}
          role={fits ? undefined : "alert"}
          className={cn(
            "mt-3 leading-snug",
            fits ? "text-muted-foreground" : "font-bold text-alert",
          )}
        >
          {fits ? tn("bookedEntersHint", late) : tn("limitsWrong", MAX_LATE)}
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onClose} className={cn(plainButton, "max-sm:flex-1")}>
            {t("cancel")}
          </button>
          <button
            type="submit"
            disabled={!fits || busy}
            className={cn(mainButton, "max-sm:flex-1")}
          >
            {t("saveChanges")}
          </button>
        </div>
      </form>
    </StaffDialog>
  );
}
