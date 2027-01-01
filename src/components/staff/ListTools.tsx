import { Search, SlidersHorizontal } from "lucide-react";
import type { ReactNode } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { field, menu, menuItem, quietButton } from "./styles";

/** Finds something in the list below it. In a narrow list its icon makes room for the words. */
export function SearchBox({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="relative min-w-0 flex-1">
      <span className="sr-only">{label}</span>
      <Search
        aria-hidden="true"
        className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground @max-[17.5rem]:hidden"
      />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="search"
        className={cn(
          field,
          "border-border bg-card pr-2 pl-10.5 text-base text-ellipsis placeholder:text-muted-foreground @max-[17.5rem]:pl-3",
        )}
      />
    </label>
  );
}

/** The button next to it, with what the list can be narrowed down to. `on` while it is. */
export function FilterMenu({
  label,
  on,
  children,
}: {
  label: string;
  on: boolean;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        data-on={on || undefined}
        className={cn(
          quietButton,
          "relative h-11.5 w-11.5 shrink-0 justify-center border border-border bg-card data-on:border-primary data-on:bg-secondary",
        )}
      >
        <SlidersHorizontal aria-hidden="true" className="size-5" />
        {on && (
          <span className="absolute -top-1 -right-1 size-3 rounded-full border-2 border-card bg-primary" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className={cn(menu, "max-h-(--radix-dropdown-menu-content-available-height) min-w-56")}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ANY = "any";

/** One thing to narrow the list down by. null is everything. */
export function FilterChoice<Value extends string>({
  title,
  any,
  value,
  options,
  onChange,
}: {
  title: string;
  /** What "everything" is called here. */
  any: string;
  value: Value | null;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value | null) => void;
}) {
  const item = cn(menuItem, "pl-9");
  return (
    <>
      <DropdownMenuLabel className="px-3">{title}</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={value ?? ANY}
        onValueChange={(next) => onChange(next === ANY ? null : (next as Value))}
      >
        <DropdownMenuRadioItem value={ANY} className={item}>
          {any}
        </DropdownMenuRadioItem>
        {options.map((option) => (
          <DropdownMenuRadioItem key={option.value} value={option.value} className={item}>
            {option.label}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </>
  );
}
