import { BearAvatar } from "@/components/BearAvatar";
import { cn } from "@/lib/utils";

/** A member's bear. Its margin depends on the width of what is around it, so it gets a box of its own size. */
export function MemberFace({ avatar, className }: { avatar: string; className?: string }) {
  return (
    <span className={cn("block size-10.5 shrink-0", className)}>
      <BearAvatar avatar={avatar} className="size-full bg-card!" />
    </span>
  );
}
