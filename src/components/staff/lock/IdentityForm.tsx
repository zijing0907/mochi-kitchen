import { Eye, EyeOff, Lock, Mail, type LucideIcon } from "lucide-react";
import { useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";

import { useI18n, type Key } from "@/lib/i18n";
import { STAFF_DOMAIN, staffEmail } from "@/lib/staff-email";
import { cn } from "@/lib/utils";

import { LockButton, lockBox, lockIcon, lockInput, lockLabel } from "./parts";

/** The whole address: a username gets the café's domain, and an address with another one stays what it is. */
function wholeAddress(typed: string): string | null {
  const address = staffEmail(typed);
  if (address.ok) return address.email;
  return address.why === "elsewhere" ? typed.trim().toLowerCase() : null;
}

/**
 * An email and password, typed on a shared tablet to prove who somebody is. Browsers are asked not to
 * keep them, because the next person there is somebody else. `send` says what was wrong with them.
 */
export function IdentityForm({
  action,
  icon: Icon,
  send,
  onProblem,
  children,
}: {
  action: string;
  icon: LucideIcon;
  send: (email: string, password: string) => Promise<void>;
  /** What is wrong with what was typed, or (null) that somebody is typing again. */
  onProblem: (problem: Key | null) => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const id = useId();
  const [readable, setReadable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<"name" | "secret" | null>(null);
  /** Somebody typed a whole address, so the café's own domain does not follow it. */
  const [whole, setWhole] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const secretField = useRef<HTMLInputElement>(null);
  const working = useRef(false);

  const typing = () => {
    setWrong(null);
    onProblem(null);
  };
  const stopAt = (
    field: RefObject<HTMLInputElement | null>,
    which: "name" | "secret",
    problem: Key,
  ) => {
    setWrong(which);
    onProblem(problem);
    field.current?.focus();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (working.current) return;
    const typed = nameField.current?.value ?? "";
    const email = wholeAddress(typed);
    if (!email) {
      return stopAt(nameField, "name", typed.trim() ? "staffAddressWrong" : "usernameMissing");
    }
    const password = secretField.current?.value ?? "";
    if (!password) return stopAt(secretField, "secret", "passwordMissing");
    working.current = true;
    setBusy(true);
    setReadable(false);
    typing();
    void send(email, password).finally(() => {
      working.current = false;
      setBusy(false);
      // Whatever came of it, the password does not wait here for the next person.
      if (secretField.current) secretField.current.value = "";
    });
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      autoComplete="off"
      className="w-full max-w-[34rem] text-left"
    >
      <label htmlFor={`${id}-name`} className={lockLabel}>
        {t("staffEmailLabel")}
      </label>
      <div className={lockBox}>
        <Mail aria-hidden="true" strokeWidth={1.75} className={lockIcon} />
        <input
          ref={nameField}
          id={`${id}-name`}
          type="text"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          placeholder={t("usernameExample")}
          aria-invalid={wrong === "name"}
          onChange={(event) => {
            setWhole(event.target.value.includes("@"));
            typing();
          }}
          className={lockInput}
        />
        {!whole && (
          <label
            htmlFor={`${id}-name`}
            className="flex max-w-[60%] shrink-0 items-center bg-[oklch(0.955_0.008_45)] px-4.5 text-[1.08rem] text-muted-foreground"
          >
            <span className="truncate">@{STAFF_DOMAIN}</span>
          </label>
        )}
      </div>

      <label htmlFor={`${id}-secret`} className={cn(lockLabel, "mt-[clamp(0.6rem,2.2cqh,1.1rem)]")}>
        {t("password")}
      </label>
      <div className={lockBox}>
        <Lock aria-hidden="true" strokeWidth={1.75} className={lockIcon} />
        <input
          ref={secretField}
          id={`${id}-secret`}
          type={readable ? "text" : "password"}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          placeholder={t("yourPassword")}
          aria-invalid={wrong === "secret"}
          onChange={typing}
          className={lockInput}
        />
        <button
          type="button"
          onClick={() => setReadable(!readable)}
          aria-label={t(readable ? "hidePassword" : "showPassword")}
          className="flex w-14 shrink-0 items-center justify-center rounded-md outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {readable ? (
            <EyeOff aria-hidden="true" strokeWidth={1.75} className="size-6" />
          ) : (
            <Eye aria-hidden="true" strokeWidth={1.75} className="size-6" />
          )}
        </button>
      </div>

      <LockButton
        type="submit"
        icon={Icon}
        busy={busy}
        className="mt-[clamp(0.9rem,3.2cqh,1.7rem)] scroll-mb-3"
      >
        {action}
      </LockButton>
      {children}
    </form>
  );
}
