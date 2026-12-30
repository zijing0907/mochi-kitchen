import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";

/** A button that is only an icon, such as the three dots of a menu. */
export function SquareButton({
  label,
  icon: Icon,
  ...props
}: { label: string; icon: LucideIcon } & Omit<ComponentProps<"button">, "className">) {
  return (
    <button
      type="button"
      aria-label={label}
      {...props}
      className="flex size-11.5 shrink-0 items-center justify-center rounded-xl bg-muted outline-hidden hover:brightness-97 focus-visible:ring-2 focus-visible:ring-ring active:brightness-94"
    >
      <Icon aria-hidden="true" className="size-6" />
    </button>
  );
}
