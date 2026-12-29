import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import avatar from "@/assets/avatar.webp";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Choose a new password — Mochi's Little Kitchen" },
      { name: "description", content: "Set a new password for your Mochi's Little Kitchen account." },
      { property: "og:title", content: "Choose a new password — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content: "Set a new password for your Mochi's Little Kitchen account.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { t } = useI18n();
  const { roles } = useStore();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // null while the emailed link is being checked.
  const [allowed, setAllowed] = useState<boolean | null>(null);

  // The emailed link signs the member in for this one purpose; without it there is nothing to change.
  useEffect(() => {
    const fromLink = window.location.hash.includes("type=recovery");
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || (session && (fromLink || event === "INITIAL_SESSION"))) {
        setAllowed(true);
      } else if (event === "INITIAL_SESSION" && !fromLink) {
        setAllowed(false);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    void supabase.auth
      .updateUser({ password })
      .then(({ error }) => {
        if (error) {
          toast.error(t("authFailed"));
          return;
        }
        toast.success(t("passwordSaved"));
        // Staff go back to work, and customers to their own page.
        void navigate({ to: roles.length > 0 ? "/staff" : "/me", replace: true });
      })
      .finally(() => setBusy(false));
  };

  return (
    <div className="bg-dots min-h-full px-6 pt-14 pb-8">
      <div className="flex flex-col items-center text-center">
        <span className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-card bg-blush-soft">
          <img src={avatar} alt="" className="w-14" />
        </span>
        <h1 className="mt-4 font-hand text-2xl tracking-wider text-sky">{t("newPasswordTitle")}</h1>
      </div>
      {allowed === false ? (
        <p role="status" className="mt-6 rounded-xl bg-blush-soft px-4 py-3 text-center text-xs leading-5 text-ink">
          {t("resetLinkInvalid")}
        </p>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-3">
          <label className="block text-xs font-bold">
            {t("newPassword")}
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 h-11 w-full rounded-full border border-input bg-card px-4 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            />
            <span className="mt-1 block font-normal text-muted-foreground">{t("passwordHint")}</span>
          </label>
          <button
            type="submit"
            disabled={busy || allowed === null}
            className="h-11 w-full rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {t("savePassword")}
          </button>
        </form>
      )}
    </div>
  );
}
