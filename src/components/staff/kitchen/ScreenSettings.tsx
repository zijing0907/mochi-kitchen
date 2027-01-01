import { Settings } from "lucide-react";
import { useId, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { chime, wakeChime, type Loudness } from "@/lib/chime";
import { useI18n, type Key } from "@/lib/i18n";
import type { Limits } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import { SCREEN_TEXT, type Screen, type TextSize } from "./screen";

const SOUNDS: readonly (readonly [Loudness, Key])[] = [
  ["low", "soundLow"],
  ["medium", "soundMedium"],
  ["loud", "soundLoud"],
];
const TEXTS: readonly (readonly [TextSize, Key])[] = [
  ["small", "textSmall"],
  ["standard", "textStandard"],
  ["large", "textLarge"],
];

/** How this screen is set, and the way out of the kitchen display. */
export function ScreenSettings({
  screen,
  onChange,
  limits,
  onExit,
}: {
  screen: Screen;
  onChange: (change: Partial<Screen>) => void;
  limits: Limits | null;
  onExit: () => void;
}) {
  const { t, fill } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={t("thisScreen")}
        className="flex w-[3.9em] touch-manipulation items-center justify-center outline-hidden focus-visible:ring-[0.2em] focus-visible:ring-sidebar-ring focus-visible:ring-inset"
      >
        <Settings aria-hidden="true" className="size-[1.6em]" strokeWidth={1.9} />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={9}
        alignOffset={9}
        collisionPadding={9}
        aria-label={t("thisScreen")}
        className={cn(
          "kitchen max-h-(--radix-popover-content-available-height) w-[25.7em] overflow-y-auto rounded-none border-0 bg-card p-0 font-kitchen text-foreground shadow-xl",
          SCREEN_TEXT,
        )}
      >
        <h2 className="border-b-2 border-foreground px-[0.8em] py-[0.62em] text-[1.4em] leading-tight font-bold">
          {t("thisScreen")}
        </h2>
        <div className="divide-y divide-line">
          <Choice
            title={t("newOrderSound")}
            options={SOUNDS}
            value={screen.sound}
            onChange={(sound) => {
              onChange({ sound });
              // So that it can be heard how loud that is.
              void wakeChime().then(() => chime({ loudness: sound }));
            }}
          />
          <Choice
            title={t("textSize")}
            options={TEXTS}
            value={screen.text}
            onChange={(text) => onChange({ text })}
          />
          {limits && (
            <div className="px-[1.12em] pt-[1.1em] pb-[1.2em]">
              <h3 className="text-[1.18em] leading-tight font-bold">{t("orderColours")}</h3>
              <p className="mt-[0.3em] text-[1.06em] leading-[1.35] font-medium text-muted-foreground">
                {fill("orderColoursHint", limits)}
              </p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onExit();
          }}
          className="h-[3.6em] w-full touch-manipulation bg-secondary outline-hidden focus-visible:ring-[0.2em] focus-visible:ring-ring focus-visible:ring-inset active:brightness-95"
        >
          <span className="text-[1.4em] font-bold">{t("exitWithPin")}</span>
        </button>
      </PopoverContent>
    </Popover>
  );
}

function Choice<Value extends string>({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: readonly (readonly [Value, Key])[];
  value: Value;
  onChange: (value: Value) => void;
}) {
  const { t } = useI18n();
  const name = useId();
  return (
    <fieldset className="px-[1.12em] pt-[1.1em] pb-[0.9em]">
      <legend className="float-left mb-[0.45em] text-[1.18em] leading-tight font-bold">
        {title}
      </legend>
      <div className="clear-both grid grid-cols-3 border border-border">
        {options.map(([one, label]) => (
          <label
            key={one}
            className="flex h-[3.2em] cursor-pointer touch-manipulation items-center justify-center border-r border-border last:border-0 has-checked:bg-foreground has-checked:text-card has-focus-visible:ring-[0.2em] has-focus-visible:ring-warn has-focus-visible:ring-inset"
          >
            <input
              type="radio"
              name={name}
              value={one}
              checked={one === value}
              onChange={() => onChange(one)}
              // Tapping the one that is chosen says it again.
              onClick={() => one === value && onChange(one)}
              className="sr-only"
            />
            <span className="text-[1.2em] font-semibold">{t(label)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
