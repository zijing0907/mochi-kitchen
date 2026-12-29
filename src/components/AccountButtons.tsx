import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { sendPasswordLink, signOut, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** Emails the signed-in member a link to choose a new password. */
export function ChangePasswordButton({ className, children }: { className: string; children: ReactNode }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const email = user?.email;
  if (!email) return null;
  return (
    <button
      type="button"
      disabled={busy}
      className={className}
      onClick={() => {
        setBusy(true);
        void sendPasswordLink(email)
          .then((ok) => (ok ? toast.success(t("passwordLinkSent")) : toast.error(t("authFailed"))))
          .finally(() => setBusy(false));
      }}
    >
      {children}
    </button>
  );
}

export function SignOutButton({ className }: { className: string }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className={className}
      onClick={() => {
        setBusy(true);
        void signOut(queryClient)
          .then(() => {
            toast(t("signedOut"));
            void navigate({ to: "/me", replace: true });
          })
          .catch(() => toast.error(t("authFailed")))
          .finally(() => setBusy(false));
      }}
    >
      {t("signOut")}
    </button>
  );
}
