import * as Dialog from "@radix-ui/react-dialog";
import { ChevronDown, Lock, Menu, Store, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";

import { LangCapsule } from "@/components/LangSwitch";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useNow } from "@/hooks/use-now";
import { useI18n } from "@/lib/i18n";
import { roleAt } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { useBranchLabel, useClock, useRoleLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { AccountMenu } from "./AccountMenu";
import { OrderBell } from "./OrderBell";
import { SideMenu } from "./SideMenu";
import { menu, menuItem, quietButton } from "./styles";
import { useAskFirst } from "./Unsaved";

export function TopBar() {
  const { t } = useI18n();
  const { role } = useDesk();
  return (
    <header className="@container/bar h-15 shrink-0 border-b border-line print:hidden">
      <div className="flex h-full items-center gap-1 px-2 md:gap-3 md:px-4.5">
        <PhoneMenu />
        <p
          aria-hidden="true"
          className="hidden text-[1.62rem] leading-none font-extrabold tracking-tight @min-[52rem]/bar:block"
        >
          {t("cafeShort")}
        </p>
        {role && (
          <>
            <BranchPicker />
            <LivePill />
          </>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1 md:gap-3">
          <Clock />
          <LangCapsule
            className="h-11 rounded-xl border-line bg-card p-1"
            side="flex h-full w-9.5 items-center justify-center rounded-lg md:w-10.5"
            line="hidden"
          />
          {role && <OrderBell />}
          <AccountMenu inBar />
          <LockNow />
        </div>
      </div>
    </header>
  );
}

/** On a phone the menu comes in from the side. */
function PhoneMenu() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        aria-label={t("openMenu")}
        className={cn(quietButton, "w-11 shrink-0 justify-center md:hidden")}
      >
        <Menu aria-hidden="true" className="size-6" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[oklch(0.268_0.047_36/0.5)] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className="staff fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-sidebar text-sidebar-foreground outline-hidden [container:side/inline-size] data-[state=open]:animate-in data-[state=open]:slide-in-from-left"
        >
          <Dialog.Title className="sr-only">{t("staffPages")}</Dialog.Title>
          <SideMenu onGo={() => setOpen(false)}>
            <AccountMenu />
          </SideMenu>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** On a shared tablet: whoever walks away locks it, and whoever comes next opens it with their own PIN. */
function LockNow() {
  const { t } = useI18n();
  const { device, signOut } = useDesk();
  const askFirst = useAskFirst();
  if (!device) return null;
  return (
    <button
      type="button"
      aria-label={t("lockAction")}
      onClick={() => askFirst(() => void signOut())}
      className={cn(
        quietButton,
        "shrink-0 gap-2 px-2.5 font-bold max-md:w-11 max-md:justify-center",
      )}
    >
      <Lock aria-hidden="true" className="size-5.5" />
      <span className="hidden @min-[54rem]/bar:block">{t("lockAction")}</span>
    </button>
  );
}

const ALL = "all";

/** The branch the pages are about. Whoever works at more than one may switch between those, and only those. */
function BranchPicker() {
  const { t } = useI18n();
  const { me, places, branchId, chooseBranch } = useDesk();
  const branchLabel = useBranchLabel();
  const roleLabel = useRoleLabel();
  const askFirst = useAskFirst();
  const name = (
    <>
      <Store aria-hidden="true" strokeWidth={1.75} className="size-5.5 shrink-0 max-sm:hidden" />
      <span className="truncate">{branchLabel(branchId)}</span>
    </>
  );
  const look = "min-w-0 gap-2 px-1.5 font-bold";
  if (places.length < 2) {
    return (
      <p data-testid="staff-branch" className={cn("flex items-center", look)}>
        {name}
      </p>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${t("switchBranch")}: ${branchLabel(branchId)}`}
        data-testid="staff-branch"
        className={cn(quietButton, look)}
      >
        {name}
        <ChevronDown aria-hidden="true" className="size-4.5 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className={cn(menu, "min-w-60")}>
        <DropdownMenuRadioGroup
          value={branchId ?? ALL}
          onValueChange={(next) => askFirst(() => chooseBranch(next === ALL ? null : next))}
        >
          {places.map((place) => {
            const role = roleAt(me, place);
            return (
              <DropdownMenuRadioItem
                key={place ?? ALL}
                value={place ?? ALL}
                className={cn(menuItem, "justify-between gap-6 pl-9 font-semibold")}
              >
                {branchLabel(place)}
                {!me.admin && role && (
                  <span className="text-sm font-normal text-muted-foreground">
                    {roleLabel(role)}
                  </span>
                )}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Getting connected takes a moment, which is not worth a word. */
const CONNECT_MS = 3_000;

/** Whether changes appear by themselves right now. */
function LivePill() {
  const { t } = useI18n();
  const { live } = useDesk();
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (live) return;
    const timer = window.setTimeout(() => setLate(true), CONNECT_MS);
    return () => {
      window.clearTimeout(timer);
      setLate(false);
    };
  }, [live]);
  const words = t(live ? "liveNow" : "liveBack");
  return (
    <p
      role="status"
      title={words}
      className={cn(
        "flex h-7.5 shrink-0 items-center gap-1.5 rounded-full px-3 text-[0.95rem] font-bold",
        live ? "bg-good-soft text-good" : "bg-warn-soft text-warn",
        !live && !late && "invisible",
      )}
    >
      {!live && <WifiOff aria-hidden="true" className="size-4 shrink-0" />}
      <span className={cn(!live && "max-sm:sr-only")}>{words}</span>
    </p>
  );
}

function Clock() {
  const { t } = useI18n();
  const clock = useClock();
  const now = useNow(5_000);
  if (now === null) return null;
  return (
    <time
      dateTime={new Date(now).toISOString()}
      title={t("malaysiaTime")}
      className="hidden font-bold whitespace-nowrap tabular-nums @min-[36rem]/bar:block"
    >
      {clock(now)}
    </time>
  );
}
