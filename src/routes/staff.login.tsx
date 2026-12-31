import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Eye,
  EyeOff,
  IdCard,
  LoaderCircle,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from "react";

import cafe from "@/assets/staff-cafe.webp";
import { CafeBrand } from "@/components/CafeBrand";
import { LangCapsule } from "@/components/LangSwitch";
import { useVisibleArea } from "@/hooks/use-visible-area";
import { useAuth } from "@/lib/auth";
import { useI18n, type Key } from "@/lib/i18n";
import { sendStaffPasswordLink, signInStaff, staffHere, type StaffTrouble } from "@/lib/staff-auth";
import { useDevice } from "@/lib/staff-device";
import { STAFF_DOMAIN, staffEmail, withoutDomain } from "@/lib/staff-email";
import { cn } from "@/lib/utils";

/** Why a staff page sent someone here. */
const REASONS = ["denied", "unconfirmed", "ended"] as const;

export const Route = createFileRoute("/staff/login")({
  /** `next`: a manager signs in to approve this device, and not to work on it. */
  validateSearch: (
    search: Record<string, unknown>,
  ): { reason?: (typeof REASONS)[number]; next?: "device" } => {
    const reason = REASONS.find((r) => r === search["reason"]);
    return { ...(reason && { reason }), ...(search["next"] === "device" && { next: "device" }) };
  },
  remountDeps: ({ search }) => search,
  head: () => ({
    meta: [
      { title: "Staff sign in — Mochi's Little Kitchen" },
      { name: "description", content: "Sign-in for the staff of Mochi's Little Kitchen." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Staff sign in — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content: "Sign-in for the staff of Mochi's Little Kitchen.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StaffLoginPage,
});

type Problem =
  StaffTrouble | "ended" | "noUsername" | "badUsername" | "elsewhere" | "noPassword" | "notSent";
const SAYS: Record<Problem, Key> = {
  wrong: "staffWrongLogin",
  unconfirmed: "staffUnconfirmed",
  denied: "staffDenied",
  tooMany: "staffTooMany",
  offline: "staffOffline",
  failed: "staffFailed",
  demo: "staffDemoMail",
  ended: "staffEnded",
  noUsername: "usernameMissing",
  badUsername: "usernameWrong",
  elsewhere: "usernameElsewhere",
  noPassword: "passwordMissing",
  notSent: "staffLinkFailed",
};
const WRONG_NAME = { missing: "noUsername", wrong: "badUsername", elsewhere: "elsewhere" } as const;

// Everything is measured in steps of the room there is, see `--spacing` below, down to what a finger
// can still hit and an eye can still read.
const labelClass = "block text-[length:max(0.95rem,--spacing(5.7))] leading-[1.3] font-bold";
const fieldClass =
  "mt-3 flex h-[max(2.9rem,--spacing(15.6))] items-stretch overflow-hidden rounded-[max(0.7rem,--spacing(3.2))] border border-border bg-card focus-within:ring-2 focus-within:ring-ring has-aria-invalid:border-primary has-aria-invalid:ring-1 has-aria-invalid:ring-primary";
const iconClass = "size-[max(1.2rem,--spacing(6.4))] shrink-0 self-center";
const inputClass =
  "w-0 min-w-0 flex-1 bg-transparent px-3 text-[length:max(1rem,--spacing(5.8))] outline-hidden placeholder:text-muted-foreground/70";

function StaffLoginPage() {
  const { t, tn } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { reason, next } = Route.useSearch();
  const [problem, setProblem] = useState<Problem | null>(reason ?? null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState<"signIn" | "link" | null>(null);
  const [readable, setReadable] = useState(false);
  // What is typed is read from the fields when it is needed, because a browser may fill them in
  // before the page is listening.
  const nameField = useRef<HTMLInputElement>(null);
  const secretField = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useVisibleArea(page, button);

  const goIn = useCallback(
    () => navigate({ to: next === "device" ? "/staff/device" : "/staff", replace: true }),
    [navigate, next],
  );
  // One of the café's shared tablets is opened with a PIN, and signs nobody in.
  const { device } = useDevice();
  const shared = device?.status === "active";
  useEffect(() => {
    if (shared) void navigate({ to: "/staff/lock", replace: true });
  }, [shared, navigate]);
  /** Two quick taps are one request: the second comes before the button is switched off. */
  const working = useRef(false);

  // Staff who are signed in already go straight on. Anyone else stays signed in, and gets the form.
  useEffect(() => {
    if (!user || working.current) return;
    let left = false;
    void staffHere(queryClient).then(({ access }) => {
      if (access === "granted" && !left) void goIn();
    });
    return () => {
      left = true;
    };
  }, [user, goIn, queryClient]);

  const forget = () => {
    setProblem(null);
    setSentTo(null);
  };
  const stopAt = (field: RefObject<HTMLInputElement | null>, why: Problem) => {
    forget();
    setProblem(why);
    field.current?.focus();
  };
  /** The whole address, or null after saying what is wrong with the username. */
  const address = () => {
    const typed = staffEmail(nameField.current?.value ?? "");
    if (typed.ok) return typed.email;
    stopAt(nameField, WRONG_NAME[typed.why]);
    return null;
  };
  const work = async (kind: "signIn" | "link", request: () => Promise<void>) => {
    working.current = true;
    setBusy(kind);
    forget();
    try {
      await request();
    } finally {
      working.current = false;
      setBusy(null);
    }
  };

  const signIn = (event: FormEvent) => {
    event.preventDefault();
    if (working.current) return;
    const email = address();
    if (!email) return;
    const password = secretField.current?.value ?? "";
    if (!password) return stopAt(secretField, "noPassword");
    setReadable(false);
    void work("signIn", async () => {
      const result = await signInStaff(email, password);
      if (result === "granted") {
        await goIn();
        return;
      }
      if (result === "denied" && secretField.current) secretField.current.value = "";
      setProblem(result);
    });
  };

  const forgot = () => {
    if (working.current) return;
    const email = address();
    if (!email) return;
    void work("link", async () => {
      const result = await sendStaffPasswordLink(email);
      if (result === "sent") setSentTo(email);
      else setProblem(result === "failed" ? "notSent" : result);
    });
  };

  const nameIsWrong =
    problem === "noUsername" || problem === "badUsername" || problem === "elsewhere";

  return (
    <div
      ref={page}
      data-testid="staff-login"
      className="staff fixed inset-0 bg-background text-foreground"
    >
      <div className="absolute inset-x-0 top-[var(--visible-top,0px)] flex h-[var(--visible-height,100dvh)] flex-col [container:page/size] beside:flex-row">
        {/* The picture is not fetched where it is not shown, such as on a phone. */}
        <aside className="relative hidden shrink-0 overflow-hidden bg-[oklch(0.905_0.058_57)] above:block above:h-[34cqh] beside:block beside:h-dvh beside:w-[45%] beside:max-w-[60rem]">
          <img
            src={cafe}
            alt=""
            loading="lazy"
            className="absolute right-0 h-full w-[66%] mask-l-from-70% object-cover object-[50%_58%] beside:w-full beside:mask-none beside:object-top"
          />
          <CafeBrand className="absolute top-[8%] left-[6.7%] w-min text-[clamp(1.6rem,4cqw,2.5rem)] leading-[1.15] beside:top-[4.4%] beside:left-[8.6%] beside:w-auto beside:text-[clamp(1.5rem,2.85vw,3rem)]" />
        </aside>

        <main className="no-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto [container:form/size]">
          {/* A step is 4px in the design, and grows and shrinks with this side of the page. */}
          <div className="mx-auto grid min-h-full max-w-[44rem] grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto_1fr_auto] items-center px-[max(1.25rem,6.7cqw)] pt-[max(1rem,--spacing(12))] pb-[max(1rem,--spacing(12))] [--spacing:clamp(2.6px,min(0.5cqh,0.63cqw),4.3px)] low:py-2.5">
            <CafeBrand className="col-start-1 row-start-1 text-[1.05rem] low:hidden above:hidden beside:hidden" />
            <p className="col-span-2 col-start-1 row-start-2 mt-5 flex h-[max(2.25rem,--spacing(12.5))] items-center gap-[0.7em] justify-self-start rounded-full bg-secondary px-[1.2em] text-[length:max(0.75rem,--spacing(5.2))] font-bold tracking-[0.15em] text-secondary-foreground uppercase low:hidden above:col-span-1 above:row-start-1 above:mt-0 beside:col-span-1 beside:row-start-1 beside:mt-0">
              <IdCard aria-hidden="true" className="size-[1.7em]" strokeWidth={1.75} />
              {t("staffPortal")}
            </p>
            <LangCapsule
              className="z-10 col-start-2 row-start-1 h-[max(2.75rem,--spacing(11.3))] border-border text-[length:max(0.9rem,--spacing(5.2))]"
              side="flex h-full items-center px-[1.1em]"
            />

            {/* With little room, the title moves up next to the language switch. */}
            <section className="col-span-2 col-start-1 row-start-3 py-4 low:row-span-3 low:row-start-1 low:self-start low:py-0">
              <h1 className="text-[length:--spacing(14.4)] leading-[1.15] font-extrabold tracking-[-0.01em] low:text-[1.4rem] low:leading-[2.75rem]">
                {t("staffSignIn")}
              </h1>
              {problem || sentTo ? (
                <Note problem={problem}>
                  {problem
                    ? tn(SAYS[problem], `@${STAFF_DOMAIN}`)
                    : tn("staffLinkSent", sentTo ?? "")}
                </Note>
              ) : (
                <p className="mt-1.5 text-[length:max(0.95rem,--spacing(6))] leading-[1.35] text-muted-foreground low:hidden">
                  {t(next === "device" ? "managerSignInHint" : "staffSignInHint")}
                </p>
              )}

              <form onSubmit={signIn} noValidate className="mt-7 low:mt-1.5">
                <label htmlFor="staff-username" className={labelClass}>
                  {t("workEmail")}
                </label>
                <div className={fieldClass}>
                  <Mail aria-hidden="true" strokeWidth={1.75} className={cn(iconClass, "ml-4")} />
                  <input
                    ref={nameField}
                    id="staff-username"
                    type="text"
                    inputMode="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="next"
                    placeholder={t("usernameExample")}
                    aria-invalid={nameIsWrong}
                    onChange={(e) => {
                      const name = withoutDomain(e.target.value);
                      if (name !== e.target.value) e.target.value = name;
                      forget();
                    }}
                    className={inputClass}
                  />
                  <label
                    htmlFor="staff-username"
                    className="flex max-w-[65%] shrink-0 items-center gap-3 border-l border-border bg-secondary px-4 text-[length:max(1rem,--spacing(5.8))] font-semibold"
                  >
                    <span className="truncate">@{STAFF_DOMAIN}</span>
                    <Lock aria-hidden="true" strokeWidth={1.75} className={iconClass} />
                  </label>
                </div>

                <label htmlFor="staff-password" className={cn(labelClass, "mt-7 low:mt-3")}>
                  {t("password")}
                </label>
                <div className={fieldClass}>
                  <Lock aria-hidden="true" strokeWidth={1.75} className={cn(iconClass, "ml-4")} />
                  <input
                    ref={secretField}
                    id="staff-password"
                    type={readable ? "text" : "password"}
                    autoComplete="current-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="go"
                    aria-invalid={problem === "noPassword"}
                    onChange={forget}
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={() => setReadable(!readable)}
                    aria-label={t(readable ? "hidePassword" : "showPassword")}
                    className="flex w-[max(3rem,--spacing(15))] shrink-0 items-center justify-center rounded-md outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    {readable ? (
                      <EyeOff aria-hidden="true" strokeWidth={1.75} className={iconClass} />
                    ) : (
                      <Eye aria-hidden="true" strokeWidth={1.75} className={iconClass} />
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={forgot}
                  disabled={busy !== null}
                  className="mt-1.5 ml-auto flex min-h-[2.75rem] items-center rounded-md text-[length:max(0.95rem,--spacing(5.5))] font-semibold text-secondary-foreground underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 low:mt-0"
                >
                  {t("forgotPassword")}
                </button>

                <button
                  ref={button}
                  type="submit"
                  disabled={busy !== null}
                  className="mt-5 flex h-[max(3rem,--spacing(18.3))] w-full scroll-mb-3 items-center justify-center gap-[0.8em] rounded-[max(0.9rem,--spacing(4))] bg-primary text-[length:max(1.1rem,--spacing(7.6))] font-bold text-primary-foreground outline-hidden transition-[filter] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:brightness-90 disabled:opacity-75"
                >
                  {busy === "signIn" ? (
                    <>
                      <LoaderCircle
                        aria-hidden="true"
                        className="size-[1.1em] animate-spin motion-reduce:animate-none"
                      />
                      {t("signingIn")}
                    </>
                  ) : (
                    <>
                      {t("signInAction")}
                      <ArrowRight aria-hidden="true" className="size-[1.2em]" />
                    </>
                  )}
                </button>
              </form>
            </section>

            <p className="col-span-2 row-start-4 flex items-center justify-center gap-[0.8em] text-[length:max(0.85rem,--spacing(5.2))] text-muted-foreground low:hidden">
              <ShieldCheck
                aria-hidden="true"
                strokeWidth={1.75}
                className="size-[1.7em] text-foreground"
              />
              {t("authorisedOnly")}
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}

/** What happened, and the way on for someone this page is not for. */
function Note({ problem, children }: { problem: Problem | null; children: string }) {
  const { t } = useI18n();
  const link = "mt-1 inline-block font-bold text-secondary-foreground underline underline-offset-4";
  return (
    <div
      role={problem ? "alert" : "status"}
      className="mt-3 rounded-[max(0.7rem,--spacing(3.2))] bg-secondary px-4 py-3 text-[length:max(0.9rem,--spacing(4.4))] leading-[1.4] font-semibold low:mt-0 low:py-2"
    >
      <p>{children}</p>
      {(problem === "elsewhere" || problem === "wrong") && (
        <Link to="/auth" search={{ redirect: "/staff" }} className={link}>
          {t("otherAddress")}
        </Link>
      )}
      {problem === "denied" && (
        <Link to="/" className={link}>
          {t("backToCafe")}
        </Link>
      )}
    </div>
  );
}
