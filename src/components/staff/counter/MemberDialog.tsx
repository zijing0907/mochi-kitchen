import { useServerFn } from "@tanstack/react-start";
import {
  CircleAlert,
  CircleCheck,
  CircleX,
  Keyboard,
  Pencil,
  Phone,
  ScanLine,
  Star,
  TicketPercent,
  UserRoundPlus,
} from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

import { QrCamera } from "@/components/QrCamera";
import { useQrImage } from "@/hooks/use-qr-image";
import { toMemberCode, withFreeCoupons, type CounterMember } from "@/lib/counter";
import { findMember } from "@/lib/counter.functions";
import { useI18n } from "@/lib/i18n";
import { inTime } from "@/lib/load";
import { toMyMobile } from "@/lib/pickup";
import { useDesk } from "@/lib/staff-desk";
import { useTill } from "@/lib/till";
import { cn } from "@/lib/utils";

import { CounterDialog, goButton, otherButton, pick as pickClass } from "./dialog";
import { Keypad } from "./Keypad";
import { MemberFace } from "./MemberFace";

/** "0123454821" is "012 345 4821", also while it is being typed. A member code stays as it is. */
function spaced(typed: string): string {
  if (!/^\d+$/.test(typed)) return typed;
  const middle = typed.length > 10 ? 7 : 6;
  return [typed.slice(0, 3), typed.slice(3, middle), typed.slice(middle)].filter(Boolean).join(" ");
}
/** The longest that a phone number or a code can be. */
const MAX_TYPED = 13;
/** Only what a phone number or a code is made of. */
const clean = (text: string) => text.toUpperCase().replace(/[^\dA-Z-]/g, "");

type Search = { phone: string } | { code: string };
const toSearch = (typed: string): Search | null => {
  const code = toMemberCode(typed);
  if (code) return { code };
  return toMyMobile(typed) ? { phone: typed } : null;
};

/** Finds the member somebody says they are: by phone number, or by the code on their phone. */
export function MemberDialog({
  onAdd,
  onClose,
}: {
  onAdd: (member: CounterMember) => void;
  onClose: () => void;
}) {
  const { t, tn } = useI18n();
  const { branchId } = useTill();
  const { recheck } = useDesk();
  const [step, setStep] = useState<"type" | "scan" | "signUp">("type");
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<CounterMember[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wrongCode, setWrongCode] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const load = useServerFn(findMember);

  const wanted = toSearch(typed);
  const look = useCallback(
    async (search: Search) => {
      setBusy(true);
      try {
        const members = await inTime(load({ data: { branchId, search } }));
        if (members) {
          setFound(members.map((member) => withFreeCoupons(member)));
          setPicked(members.length === 1 ? members[0]!.id : null);
          setStep("type");
        } else {
          toast.error(t("notAllowedNow"));
          recheck();
        }
      } catch {
        toast.error(t("counterNoAnswer"));
      } finally {
        setBusy(false);
      }
    },
    [load, branchId, recheck, t],
  );
  const edit = (next: string) => {
    setFound(null);
    setTyped(clean(next).slice(0, MAX_TYPED));
  };
  const reading = useRef(false);
  const onCode = useCallback(
    (text: string) => {
      // The camera reports the same code many times a second.
      if (reading.current) return;
      const code = toMemberCode(text);
      setWrongCode(!code);
      if (!code) return;
      reading.current = true;
      setTyped(code);
      void look({ code }).finally(() => {
        reading.current = false;
      });
    },
    [look],
  );

  const chosen = found?.find(({ id }) => id === picked);
  const missing = found?.length === 0;
  const shown = found?.[0]?.phone && "phone" in (wanted ?? {}) ? found[0].phone : spaced(typed);
  const scanning = step === "scan";
  if (step === "signUp") return <SignUp onBack={() => setStep("type")} onClose={onClose} />;
  return (
    <CounterDialog title={t("addMember")} onClose={onClose}>
      <form
        className="mt-4 flex flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (wanted && !busy && !found) void look(wanted);
        }}
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2.5">
          <div className="relative">
            <Phone
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-4 size-5.5 -translate-y-1/2"
            />
            <input
              ref={field}
              autoFocus
              // The keypad is on this page, so a tablet does not have to bring its own.
              inputMode="none"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              aria-label={t("phoneOrCode")}
              aria-invalid={missing || undefined}
              readOnly={found !== null}
              value={shown}
              onChange={(event) => edit(event.target.value)}
              className="h-15 w-full min-w-0 rounded-[0.8rem] border border-[oklch(0.58_0.04_45)] bg-card pr-12 pl-13 text-[1.35rem] font-extrabold tabular-nums outline-hidden focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-alert"
            />
            {found && (
              <button
                type="button"
                aria-label={t("clearPin")}
                onClick={() => {
                  edit("");
                  field.current?.focus();
                }}
                className="absolute top-1/2 right-1.5 flex size-11 -translate-y-1/2 items-center justify-center rounded-xl outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CircleX aria-hidden="true" className="size-5.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              edit("");
              setWrongCode(false);
              setStep(scanning ? "type" : "scan");
            }}
            className={cn(
              pickClass,
              "flex items-center gap-2 px-4 font-bold text-secondary-foreground",
            )}
          >
            {scanning ? (
              <Keyboard aria-hidden="true" className="size-5.5" />
            ) : (
              <ScanLine aria-hidden="true" className="size-5.5" />
            )}
            <span className="max-[26rem]:sr-only">{t(scanning ? "enterNumber" : "scanQr")}</span>
          </button>
        </div>

        {scanning ? (
          <div className="mt-4 text-center">
            <QrCamera onCode={onCode} hint={t("scanMemberHint")} />
            <p role="status" className="mt-2 min-h-6 font-bold text-alert">
              {busy ? "" : wrongCode && t("notMemberCode")}
            </p>
          </div>
        ) : !found ? (
          <>
            <Keypad
              label={t("enterNumber")}
              onDigits={(digits) => edit(typed + digits)}
              onDelete={() => edit(typed.slice(0, -1))}
              left={{ label: t("clearPin"), run: () => edit(""), quiet: true }}
              disabled={busy}
              className="my-3.5 h-[clamp(13rem,38dvh,17.4rem)]"
            />
            <button
              type="submit"
              disabled={!wanted || busy}
              className={cn(goButton, "mt-auto w-full shrink-0")}
            >
              {t(busy ? "lookingForMember" : wanted ? "findMember" : "enterFullPhone")}
            </button>
          </>
        ) : missing ? (
          <div className="flex flex-1 flex-col">
            <p
              role="alert"
              className="mt-3.5 mb-1.5 flex items-center gap-2 text-[1.06rem] font-bold text-alert"
            >
              <CircleAlert aria-hidden="true" className="size-5.5" />
              {t("noMemberFound")}
            </p>
            <p className="mb-3.5 text-muted-foreground">{t("noMemberHint")}</p>
            <div className="mt-auto grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setFound(null);
                  field.current?.focus();
                }}
                className={cn(goButton, "col-span-2")}
              >
                <Pencil aria-hidden="true" className="size-5" />
                {t("editNumber")}
              </button>
              <button type="button" onClick={() => setStep("signUp")} className={otherButton}>
                <UserRoundPlus aria-hidden="true" className="size-5.5 max-sm:hidden" />
                {t("signUpMember")}
              </button>
              <button type="button" onClick={onClose} className={otherButton}>
                {t("continueWithout")}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col">
            <p
              role="status"
              className="my-3.5 flex items-center gap-2 text-[1.06rem] font-bold text-good"
            >
              <CircleCheck aria-hidden="true" className="size-5.5" />
              {found.length === 1 ? t("memberFound") : tn("membersFound", found.length)}
            </p>
            {found.length === 1 ? (
              <MemberCard member={found[0]!} />
            ) : (
              <div role="radiogroup" aria-label={t("chooseMember")} className="space-y-2.5">
                {found.map((member) => (
                  <button
                    key={member.id}
                    type="button"
                    role="radio"
                    aria-checked={member.id === picked}
                    onClick={() => setPicked(member.id)}
                    className={cn(pickClass, "block w-full text-left text-foreground!")}
                  >
                    <MemberCard member={member} bare />
                  </button>
                ))}
              </div>
            )}
            <p className="my-3.5 font-medium text-muted-foreground">
              {t(found.length === 1 ? "confirmMember" : "chooseMember")}
            </p>
            <button
              type="button"
              disabled={!chosen}
              onClick={() => chosen && onAdd(chosen)}
              className={cn(goButton, "mt-auto w-full shrink-0")}
            >
              <UserRoundPlus aria-hidden="true" className="size-5.5" />
              {t("addThisMember")}
            </button>
          </div>
        )}
      </form>
    </CounterDialog>
  );
}

function MemberCard({ member, bare = false }: { member: CounterMember; bare?: boolean }) {
  const { t, tn, pick } = useI18n();
  const { order } = useTill();
  // Also the ones that need more in the order than there is so far.
  const usable = member.coupons.filter(({ modes }) => !modes || modes.includes(order.mode));
  return (
    <div
      data-testid="found-member"
      className={cn("px-4 py-3.5", !bare && "rounded-2xl bg-secondary/55")}
    >
      <div className="flex items-center gap-4">
        <MemberFace avatar={member.avatar} className="size-17" />
        <div className="min-w-0 flex-1">
          <p className="text-[1.45rem] leading-tight font-extrabold wrap-anywhere">
            {member.name ?? t("memberLabel")}
          </p>
          <p className="text-[0.95rem] text-muted-foreground">{member.code}</p>
        </div>
        <span className="shrink-0 rounded-full border border-[oklch(0.86_0.05_48)] bg-card px-3.5 py-1.5 font-bold">
          {pick(member.tier.name)}
        </span>
      </div>
      <div className="mt-3.5 grid grid-cols-2 divide-x divide-[oklch(0.88_0.045_48)] border-t border-[oklch(0.88_0.045_48)] pt-3 text-[1.03rem] font-bold">
        <span className="flex items-center justify-center gap-2">
          <Star aria-hidden="true" className="size-5.5" />
          {tn("pointsCount", member.points)}
        </span>
        <span className="flex items-center justify-center gap-2 text-center">
          <TicketPercent aria-hidden="true" className="size-5.5 shrink-0" />
          {tn("usableCoupons", usable.length)}
        </span>
      </div>
    </div>
  );
}

/** New members sign up by themselves, on their own phone. */
function SignUp({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const image = useQrImage(`${window.location.origin}/auth`);
  return (
    <CounterDialog title={t("signUpMember")} note={t("signUpHint")} onClose={onClose}>
      <div className="my-5 flex aspect-square w-full max-w-68 items-center justify-center self-center rounded-2xl border border-line bg-white p-3">
        {image && <img src={image} alt={t("signUpMember")} className="size-full" />}
      </div>
      <button type="button" onClick={onBack} className={cn(goButton, "mt-auto w-full shrink-0")}>
        {t("signUpAgain")}
      </button>
    </CounterDialog>
  );
}
