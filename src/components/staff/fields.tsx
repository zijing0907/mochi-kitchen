import { ChevronDown, Lock, Store } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { field, fieldLabel } from "./styles";

/** A list to pick one from. Tablets and phones open their own, large one. */
export function SelectField({
  label,
  value,
  placeholder,
  options,
  onChange,
  ...own
}: {
  label: string;
  /** "" while nothing is picked, which shows the placeholder. */
  value: string;
  placeholder: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  "aria-invalid"?: boolean;
}) {
  return (
    <label className="block min-w-0">
      <span className={fieldLabel}>{label}</span>
      <span className="relative mt-1.5 block">
        <select
          {...own}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={cn(
            field,
            "cursor-pointer appearance-none truncate bg-card pr-11 pl-4 disabled:cursor-default disabled:bg-muted disabled:text-muted-foreground",
            !value && "text-muted-foreground",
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
      </span>
    </label>
  );
}

/** Something that is shown like a field, but is decided elsewhere. */
export function LockedField({
  label,
  value,
  icon = false,
}: {
  label: string;
  value: string;
  /** With the sign of a branch. */
  icon?: boolean;
}) {
  return (
    <label className="block min-w-0">
      <span className={fieldLabel}>{label}</span>
      <span className="relative mt-1.5 block text-muted-foreground">
        {icon && (
          <Store
            aria-hidden="true"
            strokeWidth={1.75}
            className="absolute top-1/2 left-3.5 size-6 -translate-y-1/2"
          />
        )}
        <input
          readOnly
          value={value}
          className={cn(field, "truncate bg-muted pr-11", icon ? "pl-12.5" : "pl-4")}
        />
        <Lock
          aria-hidden="true"
          strokeWidth={1.75}
          className="absolute top-1/2 right-3.5 size-5 -translate-y-1/2"
        />
      </span>
    </label>
  );
}

/** Side by side where there is room for both. */
export const Fields = ({ children }: { children: ReactNode }) => (
  <div className="@container shrink-0">
    <div className="grid gap-x-5 gap-y-3 @md:grid-cols-2">{children}</div>
  </div>
);
