import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import avatar from "@/assets/avatar.webp";
import { Button } from "@/components/ui/button";
import { lovable } from "@/integrations/lovable/index";
import { supabase } from "@/integrations/supabase/client";
import { rememberReturn, safePath, sendPasswordLink, takeReturn, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/auth")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { redirect?: string; error?: string; error_description?: string } => {
    const redirect = search["redirect"];
    const error = search["error"];
    const description = search["error_description"];
    return {
      ...(typeof redirect === "string" ? { redirect } : {}),
      ...(typeof error === "string" ? { error } : {}),
      ...(typeof description === "string" ? { error_description: description } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Sign in — Mochi's Little Kitchen" },
      {
        name: "description",
        content:
          "Sign in or join Mochi's Little Kitchen to order, collect points and use your coupons.",
      },
      { property: "og:title", content: "Sign in — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content:
          "Sign in or join Mochi's Little Kitchen to order, collect points and use your coupons.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

const inputClass =
  "mt-1 h-11 w-full rounded-full border border-input bg-card px-4 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
const providerClass = "h-11 w-full rounded-full px-3 text-sm font-medium shadow-none";

function GoogleLogo() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-[18px]!"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function AuthPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { redirect, error: failed, error_description: failedWhy } = Route.useSearch();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const landOn = safePath(redirect) ?? "/me";

  // Already signed in (or just signed in): go back to where the guest came from.
  useEffect(() => {
    if (!user) return;
    void navigate({ to: takeReturn() ?? landOn, replace: true });
  }, [user, landOn, navigate]);

  const provider = (name: "google" | "lovable") => {
    setBusy(true);
    setProblem(null);
    setInfo(null);
    rememberReturn(landOn);
    // The provider returns to this public page; the effect above then moves on.
    void lovable.auth
      .signInWithOAuth(name, { redirect_uri: `${window.location.origin}/auth` })
      .then((result) => {
        if (result.error) setProblem(t("authFailed"));
        else if (!result.redirected) toast.success(t("signedIn"));
      })
      .catch(() => setProblem(t("authFailed")))
      .finally(() => setBusy(false));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    setInfo(null);
    const work =
      mode === "signin"
        ? supabase.auth.signInWithPassword({ email, password }).then(({ error }) => {
            if (error) setProblem(t("wrongLogin"));
            else toast.success(t("signedIn"));
          })
        : supabase.auth
            .signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/auth` } })
            .then(({ data, error }) => {
              if (error) setProblem(t("authFailed"));
              else if (data.session) toast.success(t("signedIn"));
              else {
                setInfo(t("checkEmail"));
                setMode("signin");
                setPassword("");
              }
            });
    void work.catch(() => setProblem(t("authFailed"))).finally(() => setBusy(false));
  };

  const forgot = () => {
    setProblem(null);
    setInfo(null);
    if (!email.trim()) {
      setProblem(t("emailFirst"));
      return;
    }
    setBusy(true);
    void sendPasswordLink(email.trim())
      .then((ok) => (ok ? setInfo(t("passwordLinkSent")) : setProblem(t("authFailed"))))
      .finally(() => setBusy(false));
  };

  const notice =
    problem ?? info ?? (failed ? [t("authFailed"), failedWhy].filter(Boolean).join(" ") : null);

  return (
    <div className="bg-dots min-h-full px-6 pt-14 pb-8">
      <div className="flex flex-col items-center text-center">
        <span className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-card bg-blush-soft">
          <img src={avatar} alt="" className="w-14" />
        </span>
        <h1 className="mt-4 font-hand text-2xl tracking-wider text-sky">{t(mode === "signin" ? "authSignInTitle" : "authSignUpTitle")}</h1>
        <p className="mt-1 text-xs text-muted-foreground">{t("authSignInHint")}</p>
      </div>

      {notice && (
        <p
          role="status"
          className="mt-5 rounded-xl bg-blush-soft px-4 py-3 text-center text-xs leading-5 text-ink"
        >
          {notice}
        </p>
      )}

      <form onSubmit={submit} className="mt-6 space-y-3">
        <label className="block text-xs font-bold">
          {t("email")}
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block text-xs font-bold">
          {t("password")}
          <input
            type="password"
            required
            minLength={6}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
          {mode === "signup" && (
            <span className="mt-1 block font-normal text-muted-foreground">{t("passwordHint")}</span>
          )}
        </label>
        <button
          type="submit"
          disabled={busy}
          className="h-11 w-full rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
        >
          {t(mode === "signin" ? "signInAction" : "signUpAction")}
        </button>
        {mode === "signin" && (
          <button type="button" onClick={forgot} disabled={busy} className="block w-full text-center text-xs text-sky">
            {t("forgotPassword")}
          </button>
        )}
      </form>

      <p className="mt-4 text-center text-xs text-muted-foreground">
        {t(mode === "signin" ? "noAccount" : "haveAccount")}{" "}
        <button
          type="button"
          onClick={() => {
            setMode(mode === "signin" ? "signup" : "signin");
            setProblem(null);
            setInfo(null);
          }}
          className="font-bold text-sky"
        >
          {t(mode === "signin" ? "signUpAction" : "signInAction")}
        </button>
      </p>
      {mode === "signup" && (
        <p className="mt-2 text-center text-xs text-muted-foreground">{t("authSignUpHint")}</p>
      )}

      <div className="my-5 flex items-center gap-3 text-[11px] text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        {t("orWith")}
        <span className="h-px flex-1 bg-border" />
      </div>

      <div className="space-y-3">
        {/* Google's own button colours, as its branding rules require. */}
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => provider("google")}
          className={`${providerClass} gap-2.5 border-[#747775] bg-[#FFFFFF] text-[#1F1F1F] hover:bg-[#FFFFFF] hover:text-[#1F1F1F]`}
        >
          <GoogleLogo />
          {t("continueGoogle")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => provider("lovable")}
          className={`${providerClass} gap-2.5 bg-card`}
        >
          <LovableMark className="size-[18px]!" />
          {t("continueLovable")}
        </Button>
      </div>
    </div>
  );
}
