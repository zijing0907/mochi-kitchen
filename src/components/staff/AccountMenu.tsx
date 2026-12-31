import { Lock, LogOut } from "lucide-react";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n";
import { useDesk } from "@/lib/staff-desk";
import { useBranchLabel, useRoleLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { StaffAvatar } from "./StaffAvatar";
import { menu, menuItem, quietButton } from "./styles";
import { useAskFirst } from "./Unsaved";

/**
 * Who is signed in on this device, and the way out, which on a shared tablet is to lock it: in the bar on
 * top, or at the bottom of a phone's menu.
 */
export function AccountMenu({ inBar = false }: { inBar?: boolean }) {
  const { t } = useI18n();
  const { user, me, role, device, signOut } = useDesk();
  const roleLabel = useRoleLabel();
  const branchLabel = useBranchLabel();
  const askFirst = useAskFirst();
  const [busy, setBusy] = useState(false);

  const leave = () => {
    setBusy(true);
    void signOut().finally(() => setBusy(false));
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={busy}
        aria-label={`${t("yourAccount")}: ${me.name}`}
        data-testid="staff-account"
        className={cn(
          "flex shrink-0 items-center gap-2 text-left disabled:opacity-60",
          inBar
            ? cn(quietButton, "h-13 px-1 max-md:hidden")
            : "m-2 rounded-2xl bg-sidebar-accent p-2.5 outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        )}
      >
        <StaffAvatar id={user.id} name={me.name} className="size-10.5" />
        <span
          className={cn(
            "min-w-0 flex-1 leading-[1.15rem]",
            // Without room for it, the picture stands for the name, which the button still says.
            inBar && "hidden max-w-40 @min-[44rem]/bar:block",
          )}
        >
          <span className="block truncate font-bold">{me.name}</span>
          {role && (
            <span className={cn("block truncate text-sm", inBar && "text-muted-foreground")}>
              {role === "manager" ? t("roleManagerShort") : roleLabel(role)}
            </span>
          )}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={inBar ? "bottom" : "top"}
        align={inBar ? "end" : "start"}
        className={cn(menu, "w-72")}
      >
        <div className="space-y-1 px-3 py-2">
          <p className="truncate text-lg font-extrabold">{me.name}</p>
          {user.email && <p className="truncate text-sm text-muted-foreground">{user.email}</p>}
          <ul className="pt-1 text-sm">
            {me.admin ? (
              <li>
                {roleLabel("admin")} · {branchLabel(null)}
              </li>
            ) : (
              me.places.map((place) => (
                <li key={place.branchId}>
                  {roleLabel(place.role)} · {branchLabel(place.branchId)}
                </li>
              ))
            )}
          </ul>
        </div>
        <DropdownMenuSeparator className="mx-1 bg-line" />
        <DropdownMenuItem className={menuItem} onSelect={() => askFirst(leave)}>
          {device ? <Lock aria-hidden="true" /> : <LogOut aria-hidden="true" />}
          {t(device ? "lockOrSwitch" : "signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
