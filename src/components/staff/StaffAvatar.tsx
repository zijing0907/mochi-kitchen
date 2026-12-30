import { cn } from "@/lib/utils";

const TINTS = [
  "oklch(0.877 0.06 46)",
  "oklch(0.899 0.048 115)",
  "oklch(0.89 0.03 236)",
  "oklch(0.93 0.07 88)",
  "oklch(0.89 0.035 330)",
];

/** "Mei Lin" becomes ML, 陈美琳 becomes 美琳. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0] ?? "";
  if (/\p{Script=Han}/u.test(first)) return first.slice(-2);
  return words
    .slice(0, 2)
    .map((word) => word.slice(0, 1).toUpperCase())
    .join("");
}

/** Someone's initials with bear ears, in a colour that stays theirs. Their name is always next to it. */
export function StaffAvatar({
  id,
  name,
  className,
}: {
  id: string;
  name: string;
  className: string;
}) {
  const tint = TINTS[[...id].reduce((sum, c) => sum + c.charCodeAt(0), 0) % TINTS.length];
  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      className={cn("shrink-0 select-none", className)}
      fill={tint}
    >
      <circle cx="20" cy="21" r="15" />
      <circle cx="80" cy="21" r="15" />
      <g className="fill-card" opacity="0.55">
        <circle cx="20" cy="21" r="7.5" />
        <circle cx="80" cy="21" r="7.5" />
      </g>
      <circle cx="50" cy="54" r="44" />
      <text
        x="50"
        y="55"
        textAnchor="middle"
        dominantBaseline="central"
        className="fill-[oklch(0.274_0.076_40)] font-extrabold"
        fontSize="32"
      >
        {initials(name)}
      </text>
    </svg>
  );
}
