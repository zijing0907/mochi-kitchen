import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { useLayoutEffect, useState, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { useDesk } from "@/lib/staff-desk";
import { cn } from "@/lib/utils";

import { HandoverNews } from "./HandoverNews";
import { OrderDrawer } from "./OrderDrawer";
import { OrderSound } from "./OrderSound";
import { OrderSteps } from "./OrderSteps";
import { ReadyNews } from "./ReadyNews";
import { partClass, partIcon, SideBrand, SideMenu } from "./SideMenu";
import { TopBar } from "./TopBar";
import { UnsavedProvider } from "./Unsaved";

const MENU_KEY = "mochi-staff-menu";

/** The café's colours and the two bars, filling the screen. Only the page itself scrolls. */
function Frame({ side, bar, children }: { side: ReactNode; bar: ReactNode; children: ReactNode }) {
  const { t } = useI18n();
  // This device remembers how wide its menu is. It is read before anything is drawn, so nothing jumps.
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => setWide(window.localStorage.getItem(MENU_KEY) === "wide"), []);
  const change = () => {
    window.localStorage.setItem(MENU_KEY, wide ? "narrow" : "wide");
    setWide(!wide);
  };
  const Arrows = wide ? ChevronsLeft : ChevronsRight;
  return (
    <div className="staff fixed inset-0 flex bg-background text-foreground print:static print:block">
      <aside
        className={cn(
          "hidden shrink-0 flex-col bg-sidebar text-sidebar-foreground [container:side/inline-size] md:flex print:hidden",
          wide ? "w-60" : "w-[6.0625rem]",
        )}
      >
        {side}
        <div className="mt-auto shrink-0 px-[0.45rem] pb-2 roomy:px-2.5">
          <button type="button" onClick={change} className={partClass}>
            <Arrows {...partIcon} />
            {t(wide ? "collapseMenu" : "expandMenu")}
          </button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {bar}
        <main tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto outline-hidden">
          {children}
        </main>
      </div>
    </div>
  );
}

/** Every staff page in its frame: the menu at the side, and the branch, time and new orders on top. */
export function StaffShell({ children }: { children: ReactNode }) {
  const { role } = useDesk();
  return (
    <UnsavedProvider>
      <OrderSound>
        <ReadyNews />
        <HandoverNews />
        <OrderSteps>
          <Frame side={<SideMenu />} bar={<TopBar />}>
            {role ? children : <NoBranch />}
          </Frame>
          <OrderDrawer />
        </OrderSteps>
      </OrderSound>
    </UnsavedProvider>
  );
}

/** The same frame until it is known who is there, or when that cannot be asked. */
export function StaffFrame({ children }: { children?: ReactNode }) {
  return (
    <Frame side={<SideBrand />} bar={<header className="h-15 shrink-0 border-b border-line" />}>
      {children}
    </Frame>
  );
}

function NoBranch() {
  const { t } = useI18n();
  return (
    <div className="mx-auto max-w-md px-6 pt-24 text-center">
      <h1 className="text-2xl font-extrabold">{t("noBranchTitle")}</h1>
      <p className="mt-2 leading-relaxed text-muted-foreground">{t("noBranchHint")}</p>
    </div>
  );
}

/** A page's title, what goes with it, and what can be done there. */
export function PageTitle({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex min-h-[4.4rem] shrink-0 items-center justify-between gap-4 py-3">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
        <h1 className="min-w-0 text-[1.6rem] leading-tight font-extrabold tracking-tight text-balance md:text-[1.85rem]">
          {title}
        </h1>
        {note && <p className="text-muted-foreground max-md:text-sm">{note}</p>}
      </div>
      {children}
    </header>
  );
}

/** For whoever opens the address of a page that is not theirs. */
export function NotYourPage() {
  const { t } = useI18n();
  return <p className="px-6 pt-24 text-center text-muted-foreground">{t("notYourPage")}</p>;
}
