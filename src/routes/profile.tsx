import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { BearAvatar } from "@/components/BearAvatar";
import { BottomSheet } from "@/components/BottomSheet";
import { LoadNote } from "@/components/LoadNote";
import { PageHeader } from "@/components/PageHeader";
import { MemberGuest, memberBox, memberButton } from "@/components/MembershipPanel";
import { confirmPassword, signOut, useAuth, type AuthUser } from "@/lib/auth";
import { useI18n, type Key } from "@/lib/i18n";
import type { EraseResult } from "@/lib/membership";
import { accountKey, useStore } from "@/lib/store";
import { saveProfile, eraseProfile } from "@/lib/membership.functions";
import { ChangePasswordButton } from "@/components/AccountButtons";
export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "Personal information — Mochi's Little Kitchen" },
      { name: "description", content: "Choose a bear avatar and manage your Mochi profile." },
      { property: "og:title", content: "Personal information — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content: "Choose a bear avatar and manage your Mochi profile.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ProfilePage,
});
function ProfilePage() {
  const { user } = useAuth();
  const { membership, loads } = useStore();
  const { t } = useI18n();
  return (
    <div className="min-h-full bg-dots pb-6">
      <PageHeader title={t("editProfile")} />
      {!user ? (
        <MemberGuest />
      ) : membership ? (
        <ProfileForm key={user.id} />
      ) : (
        <LoadNote
          load={loads.orders}
          loading={t("membershipLoading")}
          failed={t("membershipLoadFailed")}
        />
      )}
    </div>
  );
}
const input =
  "mt-1 w-full rounded-xl border border-input bg-card p-3 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
function ProfileForm() {
  const { t, tn, lang } = useI18n();
  const { user } = useAuth();
  const { membership: m, displayName, phone } = useStore();
  const [name, setName] = useState(displayName ?? "");
  const [fullName, setFull] = useState(m?.fullName ?? "");
  const [mobile, setMobile] = useState(phone ?? "");
  const [avatar, setAvatar] = useState(m?.avatar ?? "bear1");
  const [dob, setDob] = useState(m?.dob ?? "");
  const [confirmed, setConfirmed] = useState(false);
  const [erasing, setErasing] = useState(false);
  const qc = useQueryClient();
  const fn = useServerFn(saveProfile);
  const save = useMutation({
    mutationFn: () => fn({ data: { name, fullName, phone: mobile, avatar, dob: dob || null } }),
    onSuccess: async (s) => {
      if (s === "saved") {
        toast.success(t("profileSaved"));
        await qc.invalidateQueries({ queryKey: accountKey(user?.id ?? "") });
      } else
        toast.error(
          t(
            s === "dob_locked"
              ? "birthdayLocked"
              : s === "phone_invalid"
                ? "phoneInvalid"
                : s === "invalid" || s === "dob_invalid"
                  ? "profileInvalid"
                  : "profileFailed",
          ),
        );
    },
    onError: () => toast.error(t("profileFailed")),
  });
  return (
    <div className="space-y-4 px-4">
      <form
        className={memberBox}
        onSubmit={(e) => {
          e.preventDefault();
          if (dob && !m?.dob && !confirmed) return;
          save.mutate();
        }}
      >
        <h2 className="text-sm font-bold">{t("bearAvatar")}</h2>
        <div role="radiogroup" aria-label={t("bearAvatar")} className="my-3 grid grid-cols-4 gap-2">
          {Array.from({ length: 8 }, (_, i) => `bear${i + 1}`).map((b, i) => (
            <button
              key={b}
              type="button"
              role="radio"
              aria-checked={avatar === b}
              aria-label={tn("avatarChoice", i + 1)}
              onClick={() => setAvatar(b)}
              className={`rounded-full border-2 ${avatar === b ? "border-primary" : "border-transparent"}`}
            >
              <BearAvatar avatar={b} className="h-auto w-full" />
            </button>
          ))}
        </div>
        <div className="space-y-3">
          <label className="block text-xs">
            {t("displayNameLabel")}
            <input
              required
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={input}
            />
          </label>
          <label className="block text-xs">
            {t("fullName")}
            <input
              maxLength={80}
              value={fullName}
              onChange={(e) => setFull(e.target.value)}
              className={input}
            />
          </label>
          <label className="block text-xs">
            {t("phoneLabel")}
            <input
              type="tel"
              maxLength={20}
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              className={input}
            />
          </label>
          <label className="block text-xs">
            {t("birthdayLabel")}
            <input
              type="date"
              min="1900-01-01"
              readOnly={!!m?.dob}
              value={dob}
              onChange={(e) => {
                setDob(e.target.value);
                setConfirmed(false);
              }}
              className={input}
            />
          </label>
          <p className="text-[11px] leading-5 text-muted-foreground">
            {t(m?.dob ? "birthdayLocked" : "birthdayLockHint")}
          </p>
          {dob && !m?.dob && (
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              {t("confirmBirthday")}
            </label>
          )}
        </div>
        <button
          type="submit"
          disabled={save.isPending || (!!dob && !m?.dob && !confirmed)}
          className={`${memberButton} mt-5 w-full`}
        >
          {save.isPending ? t("loading") : t("saveProfile")}
        </button>
      </form>
      <section className={memberBox}>
        <p className="text-xs leading-5 text-muted-foreground">{t("emailManaged")}</p>
        <ChangePasswordButton className={`${memberButton} mt-3`}>{t("manageAccount")}</ChangePasswordButton>
        <p className="mt-3 text-[11px] leading-5 text-muted-foreground">{t("deleteAccountHint")}</p>
      </section>
      <button
        type="button"
        onClick={() => setErasing(true)}
        className="w-full rounded-xl bg-card p-4 text-sm text-destructive"
      >
        {t("erasePersonalData")}
      </button>
      <BottomSheet open={erasing} onClose={() => setErasing(false)} title={t("eraseDataTitle")}>
        {user && <EraseForm user={user} />}
      </BottomSheet>
    </div>
  );
}

const REFUSED: Record<Exclude<EraseResult, "erased" | "sign_in_again"> | "wrong_password", Key> = {
  unpaid_bill: "eraseUnpaidBill",
  unpaid_order: "eraseUnpaidOrder",
  order_in_progress: "eraseOrderOpen",
  last_admin: "eraseLastAdmin",
  wrong_password: "eraseWrongPassword",
  not_found: "eraseFailed",
  failed: "eraseFailed",
};

/** Deletes the account once the member has agreed and shown again that it is theirs. */
function EraseForm({ user }: { user: AuthUser }) {
  const { t, tn } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const erase = useServerFn(eraseProfile);
  const [agreed, setAgreed] = useState(false);
  const [password, setPassword] = useState("");
  const [signInAgain, setSignInAgain] = useState(false);
  const wipe = useMutation({
    mutationFn: async () => {
      if (user.hasPassword) {
        const answer = await confirmPassword(user.email ?? "", password);
        if (answer !== "right") return answer === "wrong" ? "wrong_password" : "failed";
      }
      return erase({ data: { confirm: true } });
    },
    onSuccess: async (result) => {
      if (result === "sign_in_again") setSignInAgain(true);
      else if (result !== "erased") toast.error(t(REFUSED[result]));
      else {
        toast.success(t("dataErased"));
        await signOut(queryClient);
        await navigate({ to: "/me", replace: true });
      }
    },
    onError: () => toast.error(t("eraseFailed")),
  });
  const backThroughSignIn = async () => {
    await signOut(queryClient);
    await navigate({ to: "/auth", search: { redirect: "/profile" }, replace: true });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    wipe.mutate();
  };

  if (signInAgain) {
    return (
      <div className="px-5 pb-6">
        <p className="text-sm leading-6">{t("eraseSignInAgain")}</p>
        <button
          type="button"
          onClick={() => void backThroughSignIn().catch(() => toast.error(t("eraseFailed")))}
          className={`${memberButton} mt-4 w-full`}
        >
          {t("eraseSignInAction")}
        </button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="px-5 pb-6">
      {user.email && <p className="text-xs font-bold break-all">{tn("eraseWhose", user.email)}</p>}
      <p className="mt-2 text-sm leading-6">{t("eraseDataHint")}</p>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">{t("eraseKept")}</p>
      <label className="my-4 flex gap-2 text-xs">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        {t("eraseConfirm")}
      </label>
      {user.hasPassword && (
        <label className="mb-4 block text-xs">
          {t("erasePassword")}
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={input}
          />
        </label>
      )}
      <button
        type="submit"
        disabled={!agreed || (user.hasPassword && !password) || wipe.isPending}
        className={`${memberButton} w-full`}
      >
        {wipe.isPending ? t("loading") : t("erasePersonalData")}
      </button>
    </form>
  );
}
