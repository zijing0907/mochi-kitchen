import { Store } from "lucide-react";

import { useDesk } from "@/lib/staff-desk";
import { useBranchLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { card } from "./styles";

/** For a page that is about one branch: an admin who looks at the whole café says first where they are. */
export function ChooseBranch({ title, hint }: { title: string; hint: string }) {
  const { places, chooseBranch } = useDesk();
  const branchLabel = useBranchLabel();
  return (
    <div className="mx-auto max-w-lg px-4 pt-16 pb-8 text-center">
      <h1 className="text-2xl font-extrabold">{title}</h1>
      <p className="mt-2 text-muted-foreground">{hint}</p>
      <ul className="mt-6 space-y-2.5">
        {places
          .filter((place) => place !== null)
          .map((place) => (
            <li key={place}>
              <button
                type="button"
                onClick={() => chooseBranch(place)}
                className={cn(
                  card,
                  "flex min-h-15 w-full items-center gap-3 px-5 text-left text-lg font-bold outline-hidden hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring",
                )}
              >
                <Store aria-hidden="true" strokeWidth={1.75} className="size-6" />
                {branchLabel(place)}
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}
