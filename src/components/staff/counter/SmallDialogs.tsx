import { useState } from "react";

import { MAX_NAME, MAX_NOTE } from "@/lib/counter";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { field, fieldLabel } from "../styles";
import { CounterDialog, goButton, otherButton } from "./dialog";

/** What the kitchen should know about the order. */
export function NoteDialog({
  note,
  onSave,
  onClose,
}: {
  note: string;
  onSave: (note: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [typed, setTyped] = useState(note);
  return (
    <CounterDialog title={t(note ? "editNote" : "addNote")} note={t("noteHint")} onClose={onClose}>
      <form
        className="mt-4 flex flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(typed.trim());
        }}
      >
        <textarea
          autoFocus
          aria-label={t("noteField")}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          maxLength={MAX_NOTE}
          rows={4}
          className={cn(field, "h-auto resize-none bg-card px-4 py-3 leading-snug")}
        />
        <button type="submit" className={cn(goButton, "mt-4 w-full max-sm:mt-auto")}>
          {t("saveNote")}
        </button>
      </form>
    </CounterDialog>
  );
}

/** Puts the order aside, under the customer's name if they say it. */
export function HoldDialog({
  name: known,
  busy,
  onHold,
  onClose,
}: {
  /** From when it was on hold before. */
  name: string;
  busy: boolean;
  onHold: (name: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(known);
  return (
    <CounterDialog title={t("holdAsk")} note={t("holdHint")} onClose={onClose}>
      <form
        className="mt-4 flex flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          onHold(name.trim());
        }}
      >
        <label className={fieldLabel}>
          {t("customerNameField")}
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={MAX_NAME}
            autoComplete="off"
            className={cn(field, "mt-1.5 h-13 bg-card px-4 font-normal")}
          />
        </label>
        <div className="mt-5 grid grid-cols-2 gap-2.5 max-sm:mt-auto">
          <button type="button" onClick={onClose} className={otherButton}>
            {t("goBackAction")}
          </button>
          <button type="submit" disabled={busy} className={goButton}>
            {t("holdOrder")}
          </button>
        </div>
      </form>
    </CounterDialog>
  );
}
