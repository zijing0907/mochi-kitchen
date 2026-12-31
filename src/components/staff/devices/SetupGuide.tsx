import { Link } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";

import { modelOf } from "@/lib/device";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { StaffDialog } from "../dialogs";
import { MODEL_NAME } from "../lock/says";
import { mainButton } from "../styles";

const STEPS = ["guideSignIn", "guideAuthorise", "guidePins"] as const;

/** How a tablet becomes one of the branch's, and the way to do it here unless this is one already. */
export function SetupGuide({ canApprove, onClose }: { canApprove: boolean; onClose: () => void }) {
  const { t, tn } = useI18n();
  const [model] = useState(() => modelOf(navigator));
  return (
    <StaffDialog title={t("guideTitle")} onClose={onClose}>
      <ol className="mt-5 space-y-4">
        {STEPS.map((step, i) => (
          <li key={step} className="flex gap-3.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary font-extrabold text-secondary-foreground">
              {i + 1}
            </span>
            <p className="pt-0.5 text-[1.05rem] leading-relaxed">{t(step)}</p>
          </li>
        ))}
      </ol>
      {canApprove && (
        <Link to="/staff/device" className={cn(mainButton, "mt-6 h-13 w-full")}>
          <ShieldCheck aria-hidden="true" className="size-5.5" />
          {tn("authoriseThis", t(MODEL_NAME[model]))}
        </Link>
      )}
    </StaffDialog>
  );
}
