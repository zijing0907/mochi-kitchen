import bear from "@/assets/avatar.webp";

// Stand-in avatars: Mochi's face on eight pastel backgrounds, all served from this project. The
// eight original drawings lived in the previous project's file storage and were not in the export.
const TINTS = [
  "bg-blush-soft",
  "bg-sky-soft",
  "bg-secondary",
  "bg-blush",
  "bg-accent",
  "bg-muted",
  "bg-card",
  "bg-sky",
] as const;

export function BearAvatar({
  avatar = "bear1",
  className = "h-16 w-16",
}: {
  avatar?: string;
  className?: string;
}) {
  const n = Number(avatar.replace("bear", "")) - 1;
  const tint = TINTS[n] ?? TINTS[0];
  return (
    <img
      src={bear}
      alt=""
      width={256}
      height={256}
      className={`aspect-square rounded-full object-contain p-[12%] ${tint} ${className}`}
    />
  );
}
