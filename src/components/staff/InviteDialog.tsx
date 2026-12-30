import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { useI18n, type Key } from "@/lib/i18n";
import { inTime } from "@/lib/load";
import { rolesToGive, type InviteResult, type NewStaff, type StaffRole } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { inviteTeamMember } from "@/lib/staff.functions";
import { useBranchLabel, useRoleLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { StaffDialog } from "./dialogs";
import { Fields, LockedField, SelectField } from "./fields";
import { INVITE_SAYS } from "./invite-says";
import { field, fieldLabel, mainButton, plainButton } from "./styles";
import { useSend } from "./use-send";

type Missing = "name" | "email" | "role" | "branch";
const ASKS: Record<Missing, Key> = {
  name: "staffNameMissing",
  email: "staffEmailWrong",
  role: "chooseRole",
  branch: "chooseBranchHere",
};

/** Invites someone to the team. What was typed stays until they are invited or the window is closed. */
export function InviteDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { me, branchId: scope, places, refresh, recheck } = useDesk();
  const roleLabel = useRoleLabel();
  const branchLabel = useBranchLabel();
  const invite = useServerFn(inviteTeamMember);
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const branchId = role === "admin" ? null : (scope ?? picked);
  const [missing, setMissing] = useState<Missing | null>(null);

  const sending = useMutation({
    mutationFn: ({ again, ...who }: NewStaff & { again: boolean }): Promise<InviteResult> =>
      inTime(invite({ data: { ...who, again } })),
    onSuccess: async (result) => {
      // What they may do themselves may have changed.
      if (result === "forbidden") recheck();
      if (result !== "invited" && result !== "granted") return;
      toast.success(t(INVITE_SAYS[result]));
      onClose();
      await refresh();
    },
    // Without an answer it may have worked all the same.
    onError: () => void refresh(),
  });
  const refusal = sending.isError
    ? "failed"
    : sending.data === "invited" || sending.data === "granted"
      ? null
      : (sending.data ?? null);
  const says = missing ? ASKS[missing] : refusal && INVITE_SAYS[refusal];
  /** What went wrong was about what stood there before. */
  const changed =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setMissing(null);
      if (!sending.isPending) sending.reset();
    };

  const post = useSend(sending.mutateAsync);
  const send = (again: boolean) => {
    const who = { name: name.trim(), email: email.trim() };
    const what: Missing | null = !who.name
      ? "name"
      : !/^\S+@\S+\.\S+$/.test(who.email)
        ? "email"
        : !role
          ? "role"
          : role !== "admin" && !branchId
            ? "branch"
            : null;
    setMissing(what);
    if (what || !role) {
      form.current
        ?.querySelector<HTMLElement>(`[name="${what}"], [data-field="${what}"] select`)
        ?.focus();
      return;
    }
    post({ ...who, role, branchId, again });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    send(false);
  };
  const input = cn(field, "mt-1.5 bg-card px-4 placeholder:text-muted-foreground");

  return (
    <StaffDialog title={t("inviteStaff")} onClose={onClose}>
      <form ref={form} onSubmit={submit} noValidate className="mt-4 space-y-4">
        <label className="block">
          <span className={fieldLabel}>{t("staffName")}</span>
          <input
            name="name"
            autoComplete="off"
            maxLength={80}
            value={name}
            onChange={(event) => changed(setName)(event.target.value)}
            aria-invalid={missing === "name"}
            className={input}
          />
        </label>
        <label className="block">
          <span className={fieldLabel}>{t("workEmail")}</span>
          <input
            name="email"
            type="email"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={255}
            value={email}
            onChange={(event) => changed(setEmail)(event.target.value)}
            aria-invalid={missing === "email" || refusal === "demo"}
            className={input}
          />
        </label>
        <Fields>
          <div data-field="role">
            <SelectField
              label={t("role")}
              value={role ?? ""}
              placeholder={t("chooseRole")}
              aria-invalid={missing === "role"}
              options={rolesToGive(me).map((r) => ({ value: r, label: roleLabel(r) }))}
              onChange={(next) => changed(setRole)(next as StaffRole)}
            />
          </div>
          <div data-field="branch">
            {role === "admin" || scope !== null ? (
              <LockedField icon label={t("branchLabel")} value={branchLabel(branchId)} />
            ) : (
              <SelectField
                label={t("branchLabel")}
                value={branchId ?? ""}
                placeholder={t("chooseBranchHere")}
                aria-invalid={missing === "branch"}
                options={places.flatMap((id) =>
                  id === null ? [] : [{ value: id, label: branchLabel(id) }],
                )}
                onChange={changed(setPicked)}
              />
            )}
          </div>
        </Fields>
        {says ? (
          <p role="alert" className="rounded-xl bg-secondary p-3 text-secondary-foreground">
            {t(says)}{" "}
            {refusal === "duplicate" && !missing && (
              <button
                type="button"
                onClick={() => send(true)}
                className="font-bold underline underline-offset-4"
              >
                {t("inviteReplace")}
              </button>
            )}
          </p>
        ) : (
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t(role === "admin" ? "toAdminNote" : "inviteHint")}
          </p>
        )}
        <div className="flex justify-end gap-3 pt-1">
          <button type="button" onClick={onClose} className={cn(plainButton, "max-sm:flex-1")}>
            {t("cancel")}
          </button>
          <button
            type="submit"
            disabled={sending.isPending}
            className={cn(mainButton, "max-sm:flex-1")}
          >
            {t("inviteAction")}
          </button>
        </div>
      </form>
    </StaffDialog>
  );
}
