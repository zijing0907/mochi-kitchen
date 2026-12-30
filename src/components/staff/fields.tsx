import { ChevronDown, Lock, Store } from "lucide-react";
import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { field, fieldLabel } from "./styles";

/** A field under its name. `hint` says something about it at the other end of that line. */
function Named({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <label htmlFor={id} className={fieldLabel}>
          {label}
        </label>
        {hint && (
          <span id={`${id}-hint`} className="text-[0.92rem] tracking-tight text-muted-foreground">
            {hint}
          </span>
        )}
      </div>
      <div className="relative mt-1.5">{children}</div>
    </div>
  );
}

/** A list to pick one from. Tablets and phones open their own, large one. */
export function SelectField({
  label,
  value,
  placeholder,
  options,
  onChange,
  marked = false,
  ...own
}: {
  label: string;
  /** "" while nothing is picked, which shows the placeholder. */
  value: string;
  placeholder: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  /** Something else is picked than what is saved. */
  marked?: boolean;
  disabled?: boolean;
  "aria-invalid"?: boolean;
}) {
  const id = useId();
  return (
    <Named id={id} label={label}>
      <select
        {...own}
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          field,
          "cursor-pointer appearance-none truncate bg-card pr-11 pl-4 disabled:cursor-default disabled:bg-muted disabled:text-muted-foreground",
          !value && "text-muted-foreground",
          marked && "border-primary",
        )}
      >
        <option value="" disabled hidden>
          {placeholder}
        </option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3.5 size-5 -translate-y-1/2"
      />
    </Named>
  );
}

/** Something that is shown like a field, but is decided elsewhere. */
export function LockedField({
  label,
  value,
  hint,
  icon = false,
}: {
  label: string;
  value: string;
  /** Who decides it. */
  hint?: string | undefined;
  /** With the sign of a branch. */
  icon?: boolean;
}) {
  const id = useId();
  return (
    <Named id={id} label={label} hint={hint}>
      <div className="text-muted-foreground">
        {icon && (
          <Store
            aria-hidden="true"
            strokeWidth={1.75}
            className="absolute top-1/2 left-3.5 size-6 -translate-y-1/2"
          />
        )}
        <input
          id={id}
          readOnly
          aria-describedby={hint && `${id}-hint`}
          value={value}
          className={cn(field, "truncate bg-muted pr-11", icon ? "pl-12.5" : "pl-4")}
        />
        <Lock
          aria-hidden="true"
          strokeWidth={1.75}
          className="absolute top-1/2 right-3.5 size-5 -translate-y-1/2"
        />
      </div>
    </Named>
  );
}

/** Side by side where there is room for both. */
export const Fields = ({ children }: { children: ReactNode }) => (
  <div className="@container shrink-0">
    <div className="grid items-end gap-x-4 gap-y-3 @md:grid-cols-2">{children}</div>
  </div>
);
