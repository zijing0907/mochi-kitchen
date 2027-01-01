import { Link } from "@tanstack/react-router";
import { ChevronRight, TriangleAlert } from "lucide-react";

import { isRunning } from "@/lib/counter";
import { useI18n } from "@/lib/i18n";
import { rmSen } from "@/lib/pickup";
import { useTill } from "@/lib/till";

/** Payments at this branch that are not over: somebody left their page, so nobody may charge them again. */
export function OpenPayments() {
  const { tn } = useI18n();
  const { info, paying } = useTill();
  const open =
    info?.payments.filter(({ id, state }) => isRunning(state) && id !== paying?.id) ?? [];
  if (open.length === 0) return null;
  return (
    <ul className="mb-3 space-y-2">
      {open.map(({ id, state, method, amount, cashier }) => (
        <li key={id}>
          <Link
            to="/staff/cashier/pay"
            search={{ payment: id }}
            data-testid="open-payment"
            className="flex min-h-12 items-center gap-2.5 rounded-[0.7rem] bg-warn-soft px-3.5 py-2 leading-tight font-bold text-warn outline-hidden hover:brightness-97 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <TriangleAlert aria-hidden="true" className="size-5 shrink-0" />
            <span className="min-w-0 flex-1">
              {tn(
                state === "checking"
                  ? "paymentUnclear"
                  : method === "card"
                    ? "cardWaiting"
                    : "qrWaiting",
                rmSen(amount),
              )}
              <span className="block font-semibold">{cashier}</span>
            </span>
            <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
