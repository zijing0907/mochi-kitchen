import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import scanIcon from "@/assets/i-scan.webp";
import { BottomSheet } from "@/components/BottomSheet";
import { QrCamera } from "@/components/QrCamera";
import { useI18n } from "@/lib/i18n";
import { tableFromScan } from "@/lib/menu";
import { useStore } from "@/lib/store";

type Problem = "scanNotTable" | "tableUnavailable" | "tableCheckFailed";

/** Reads a table's QR code with the camera and starts dining in at that table. There is no typing a table in. */
export function ScanSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, tn } = useI18n();
  const { enterTable } = useStore();
  const navigate = useNavigate();
  const [problem, setProblem] = useState<Problem | null>(null);
  const busy = useRef(false);
  const refused = useRef<string | null>(null);

  useEffect(() => {
    if (open) return;
    setProblem(null);
    refused.current = null;
  }, [open]);

  const onCode = useCallback(
    (text: string) => {
      // The camera reports the same code many times a second; each code is tried once.
      if (busy.current || refused.current === text) return;
      const table = tableFromScan(text);
      if (!table) {
        refused.current = text;
        setProblem("scanNotTable");
        return;
      }
      busy.current = true;
      void enterTable(table)
        .then((result) => {
          if (result.ok) {
            toast.success(tn("tableJoined", result.tableNo));
            onClose();
            void navigate({ to: "/menu" });
          } else {
            refused.current = text;
            setProblem(result.error);
          }
        })
        .finally(() => {
          busy.current = false;
        });
    },
    [enterTable, navigate, onClose, tn],
  );

  return (
    <BottomSheet open={open} onClose={onClose} title={t("scanTitle")}>
      <div className="px-4 pb-6 text-center">
        {open && <QrCamera onCode={onCode} hint={t("scanHint")} />}
        {problem && (
          <p role="alert" className="mt-3 text-sm font-bold text-primary">
            {t(problem)}
          </p>
        )}
        <img src={scanIcon} alt="" className="mx-auto mt-3 h-12 object-contain" />
      </div>
    </BottomSheet>
  );
}
