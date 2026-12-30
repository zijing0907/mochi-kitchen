import type { Key } from "@/lib/i18n";
import type { StaffRole, Team, TeamInvite, TeamMember } from "@/lib/staff";

export type EntryStatus = "active" | "waiting" | "invited" | "expired" | "inactive";
export const STATUS_LABEL: Record<EntryStatus, Key> = {
  active: "statusActive",
  waiting: "statusWaiting",
  invited: "statusInvited",
  expired: "statusExpired",
  inactive: "statusInactive",
};
const ORDER = Object.keys(STATUS_LABEL);

/** Someone in the team list: on the team already, or invited to it. */
export type Entry = {
  id: string;
  name: string;
  email: string;
  status: EntryStatus;
  roles: (StaffRole | "staff")[];
  /** Where they work or are invited to; empty for the whole café, or for nowhere yet. */
  branchIds: string[];
} & ({ member: TeamMember; invite?: undefined } | { invite: TeamInvite; member?: undefined });

const once = <T>(values: T[]): T[] => [...new Set(values)];

function memberEntry(member: TeamMember, scope: string | null): Entry {
  const here = member.places.filter((place) => scope === null || place.branchId === scope);
  const working = here.filter((place) => place.active);
  // Someone who works somewhere is shown as what they are there, and otherwise as what they were.
  const shown = working.length > 0 ? working : here;
  return {
    id: member.userId,
    name: member.name,
    email: member.email,
    status: member.admin || working.length > 0 ? "active" : member.waiting ? "waiting" : "inactive",
    roles: member.admin
      ? ["admin"]
      : member.waiting
        ? ["staff"]
        : once(shown.map((place) => place.role)),
    branchIds: member.admin ? [] : shown.map((place) => place.branchId),
    member,
  };
}

const inviteEntry = (invite: TeamInvite, now: number): Entry => ({
  id: invite.id,
  name: invite.name || invite.email,
  email: invite.email,
  status: invite.expiresAt > now ? "invited" : "expired",
  roles: [invite.role],
  branchIds: invite.branchId ? [invite.branchId] : [],
  invite,
});

/**
 * Everyone at a branch, or (null) in the whole café: who works first, then who is still to come, then
 * who left. Whoever is looking comes after the others, whom they may be able to change.
 */
export const toEntries = (team: Team, scope: string | null, now: number, self: string): Entry[] =>
  [
    ...team.members.map((member) => memberEntry(member, scope)),
    ...team.invites.map((invite) => inviteEntry(invite, now)),
  ].sort(
    (a, b) =>
      ORDER.indexOf(a.status) - ORDER.indexOf(b.status) ||
      Number(a.id === self) - Number(b.id === self),
  );

/** Who is on the team, and who is invited to it. */
export const TEAM_TABS = ["members", "invitations"] as const;
export type TeamTab = (typeof TEAM_TABS)[number];
export const tabOf = ({ invite }: Entry): TeamTab => (invite ? "invitations" : "members");
/** The usual list is not worth a word in the address. */
export const inAddress = (tab: TeamTab) => (tab === "members" ? undefined : tab);

/** What each of the two can be narrowed to. */
export const TAB_STATUSES: Record<TeamTab, readonly EntryStatus[]> = {
  members: ["active", "inactive"],
  invitations: ["invited", "expired"],
};
export type Filter = {
  text: string;
  role: StaffRole | null;
  status: Record<TeamTab, EntryStatus | null>;
};
export const NO_FILTER: Filter = {
  text: "",
  role: null,
  status: { members: null, invitations: null },
};

export function matches(entry: Entry, { text, role, status }: Filter): boolean {
  const wanted = text.trim().toLowerCase();
  const asked = status[tabOf(entry)];
  // Without a branch they cannot work either.
  const is = entry.status === "waiting" ? "inactive" : entry.status;
  return (
    `${entry.name}\n${entry.email}`.toLowerCase().includes(wanted) &&
    (role === null || entry.roles.includes(role)) &&
    (asked === null || asked === is)
  );
}
