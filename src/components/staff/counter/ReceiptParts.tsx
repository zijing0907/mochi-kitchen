import {
  AlertTriangle,
  CircleAlert,
  CircleCheck,
  FlaskConical,
  Mail,
  Printer,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { LoadNote } from "@/components/LoadNote";
import { useI18n } from "@/lib/i18n";
import type { ReceiptInfo } from "@/lib/receipt";
import { useClock } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { card } from "../styles";
import { CounterHead } from "./CounterPage";
import { otherButton } from "./dialog";
import { MemberFace } from "./MemberFace";
import { Paper } from "./Paper";
import type { ReceiptCopies } from "./use-receipt";

/** A receipt's page: the paper on the left, what can be done with it on the right. On a phone that comes first. */
export function ReceiptPage({
  title,
  badge,
  onBack,
  copies: { info, load, gone, reprintAt, sheet },
  children,
}: {
  title: string;
  badge?: ReactNode;
  onBack?: (() => void) | undefined;
  copies: ReceiptCopies;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-full flex-col px-3 pb-3 md:px-4.5 md:pb-4 panels:h-full">
      <CounterHead title={title} onBack={onBack}>
        {info && badge}
      </CounterHead>
      {!info ? (
        <div className={cn(card, "flex flex-1 px-5 py-8")}>
          {gone ? (
            <p className="m-auto text-center text-muted-foreground">{t("noReceipt")}</p>
          ) : (
            <LoadNote load={load} failed={t("receiptFailed")} className="m-auto" />
          )}
        </div>
      ) : (
        <div className="grid flex-1 gap-3.5 md:grid-cols-[minmax(0,1fr)_clamp(20rem,43%,30.25rem)] panels:min-h-0 panels:grid-rows-[minmax(0,1fr)]">
          <div
            tabIndex={0}
            className="flex min-w-0 rounded-2xl bg-[#e6ddd6] p-3 outline-hidden focus-visible:ring-2 focus-visible:ring-ring max-md:order-last md:p-4 panels:min-h-0 panels:overflow-y-auto"
          >
            <Paper
              paper={info.paper}
              reprintAt={reprintAt}
              className="m-auto w-full max-w-[25.25rem] shadow-[0_5px_18px_rgb(51_23_15/0.16)]"
            />
          </div>
          <section
            data-testid="receipt-desk"
            className={cn(
              card,
              "flex min-w-0 flex-col px-4 py-4 md:px-5 panels:min-h-0 panels:overflow-y-auto",
            )}
          >
            {children}
          </section>
        </div>
      )}
      {sheet}
    </div>
  );
}

const TONES = { warn: "bg-warn-soft text-warn", quiet: "bg-muted text-busy" };
/** What has to be known first. */
export function BigNote({
  tone,
  icon: Icon = AlertTriangle,
  title,
  children,
}: {
  tone: keyof typeof TONES;
  icon?: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === "warn" ? "alert" : undefined}
      className={cn(
        "mb-1 flex shrink-0 gap-3 rounded-[0.8rem] px-4 py-3 leading-snug font-semibold",
        TONES[tone],
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-6 shrink-0" />
      <div>
        <p className="text-[1.06rem] font-extrabold">{title}</p>
        {children}
      </div>
    </div>
  );
}

/** The members whose points are on the receipt. */
export function ReceiptMembers({ members }: { members: ReceiptInfo["members"] }) {
  const { t, pick, fill, tn } = useI18n();
  return members.map(({ name, avatar, tier, points }, at) => (
    <p
      key={at}
      data-testid="receipt-member"
      className="mb-1 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 rounded-[0.8rem] bg-secondary/50 py-2 pr-3.5 pl-2.5 leading-tight font-bold"
    >
      <MemberFace avatar={avatar} />
      <span className="min-w-0 flex-1">
        {name ?? t("memberLabel")}
        <span className="ml-2 text-[0.93rem] font-semibold whitespace-nowrap text-muted-foreground">
          {pick(tier)}
        </span>
      </span>
      {points && points.earned > 0 && (
        <span className="tabular-nums">
          {points.balance === null
            ? tn("pointsPlus", points.earned)
            : fill("pointsNow", { earned: points.earned, balance: points.balance })}
        </span>
      )}
    </p>
  ));
}

const part = "shrink-0 border-b border-line py-4 last-of-type:border-0";
const partTitle = "mb-2.5 flex items-center justify-between gap-3";
const partButton = cn(otherButton, "h-13.5 w-full border-primary text-primary");
const Worked = ({ children }: { children: ReactNode }) => (
  <p role="status" className="mt-2.5 flex items-center gap-2 font-bold text-good">
    <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
    {children}
  </p>
);

export function PrintPart({ copies, first }: { copies: ReceiptCopies; first: boolean }) {
  const { t, tn } = useI18n();
  const clock = useClock();
  const { busy, last, isCopy, hand } = copies;
  const failed = last.print?.worked === false;
  return (
    <section className={part} aria-label={t("counterPrinter")}>
      <div className={partTitle}>
        <h2 className="text-[1.2rem] font-extrabold">{t("counterPrinter")}</h2>
        <span
          className={cn(
            "flex items-center gap-1.5 text-[0.95rem] font-bold",
            failed ? "text-alert" : "text-good",
          )}
        >
          {failed ? (
            <CircleAlert aria-hidden="true" className="size-4.5" />
          ) : (
            <CircleCheck aria-hidden="true" className="size-4.5" />
          )}
          {t(failed ? "outOfPaper" : "printerReady")}
        </span>
      </div>
      <button
        type="button"
        autoFocus={first}
        disabled={busy !== null}
        onClick={() => void hand("print")}
        className={partButton}
      >
        <Printer aria-hidden="true" className="size-5.5 shrink-0" />
        {t(failed ? "printAgain" : isCopy("print") ? "printCopy" : "printTheReceipt")}
      </button>
      {last.print?.worked && <Worked>{tn("printedAt", clock(last.print.at))}</Worked>}
    </section>
  );
}

/** Good enough to try: the server decides. */
const looksRight = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

/** A member's address is there already, mostly hidden. Any other is typed for this one receipt and not kept. */
export function EmailPart({ copies, first }: { copies: ReceiptCopies; first: boolean }) {
  const { t, tn } = useI18n();
  const { info, busy, last, hand } = copies;
  const known = info?.email ?? null;
  const [typed, setTyped] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const typing = typed !== null || known === null;
  const to = typed?.trim() ?? "";
  const ready = typing ? looksRight(to) : true;
  const failed = last.email?.worked === false && !touched;
  useEffect(() => {
    if (first) field.current?.focus();
  }, [first]);
  const box = cn(
    "mb-2.5 flex h-13 items-center gap-2.5 rounded-xl border pr-2 pl-3.5 font-semibold",
    failed ? "border-alert" : "border-[oklch(0.59_0.034_44)]",
  );
  const small =
    "h-11 shrink-0 rounded-lg px-2 font-bold text-secondary-foreground underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <form
      className={part}
      aria-label={t("email")}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || busy) return;
        setTouched(false);
        void hand("email", typing ? to : null);
      }}
    >
      <h2 className={cn(partTitle, "text-[1.2rem] font-extrabold")}>{t("email")}</h2>
      {typing ? (
        <>
          <label
            className={cn(
              box,
              "focus-within:ring-2 focus-within:ring-ring focus-within:ring-inset",
            )}
          >
            <Mail aria-hidden="true" className="size-5.5 shrink-0" />
            <input
              ref={field}
              type="email"
              inputMode="email"
              autoComplete="off"
              value={typed ?? ""}
              maxLength={255}
              aria-label={t("customerEmail")}
              aria-invalid={failed}
              placeholder={t("customerEmail")}
              onChange={(event) => {
                setTyped(event.target.value);
                setTouched(true);
              }}
              className="h-full min-w-0 flex-1 bg-transparent outline-hidden placeholder:text-muted-foreground"
            />
          </label>
          <div className="-mt-1.5 mb-1.5 flex flex-wrap items-center justify-between gap-x-3">
            <p className="py-1 font-medium text-muted-foreground">{t("customerEmailNote")}</p>
            {known !== null && (
              <button
                type="button"
                onClick={() => {
                  setTyped(null);
                  setTouched(true);
                }}
                className={cn(small, "-mr-2")}
              >
                {t("memberEmail")}
              </button>
            )}
          </div>
        </>
      ) : (
        <div className={box}>
          <Mail aria-hidden="true" className="size-5.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{known}</span>
          <button
            type="button"
            onClick={() => {
              setTyped("");
              setTouched(true);
              requestAnimationFrame(() => field.current?.focus());
            }}
            className={small}
          >
            {t("editEmail")}
          </button>
        </div>
      )}
      {failed && (
        <p role="alert" className="mb-2.5 flex items-center gap-2 font-bold text-alert">
          <CircleAlert aria-hidden="true" className="size-5 shrink-0" />
          {t("emailNotSent")}
        </p>
      )}
      <button type="submit" disabled={!ready || busy !== null} className={partButton}>
        {ready && <Mail aria-hidden="true" className="size-5.5 shrink-0" />}
        {t(
          !ready
            ? "enterEmail"
            : busy === "email"
              ? "sendingReceipt"
              : failed
                ? "sendAgain"
                : "sendTheReceipt",
        )}
      </button>
      {last.email?.worked && last.email.sentTo && (
        <Worked>{tn("receiptSentTo", last.email.sentTo)}</Worked>
      )}
    </form>
  );
}

/** Stands where a real printer and a real email service would answer. */
export function ReceiptDemo({ copies: { fails, setFails } }: { copies: ReceiptCopies }) {
  const { t } = useI18n();
  return (
    <div
      data-testid="demo-receipt"
      className="mb-3 shrink-0 rounded-[0.8rem] border border-dashed border-warn/55 bg-warn-soft/60 px-3 pt-2 pb-1 text-warn"
    >
      <p className="flex gap-2 text-[0.95rem] leading-snug font-bold">
        <FlaskConical aria-hidden="true" className="mt-0.5 size-4.5 shrink-0" />
        {t("demoReceiptPanel")}
      </p>
      <div className="flex flex-wrap gap-x-5">
        {(["print", "email"] as const).map((way) => (
          <label
            key={way}
            className="flex min-h-11 items-center gap-2.5 text-[0.95rem] font-bold text-foreground"
          >
            <input
              type="checkbox"
              checked={fails[way]}
              onChange={(event) => setFails({ ...fails, [way]: event.target.checked })}
              className="size-5 accent-primary"
            />
            {t(way === "print" ? "demoNoPaper" : "demoNoEmail")}
          </label>
        ))}
      </div>
    </div>
  );
}
