// The café's own email domain, which the staff sign-in adds to a username. Each environment sets its
// own with VITE_STAFF_EMAIL_DOMAIN; it is only how staff type their address, never what lets them in.
const DEMO_DOMAIN = "mochi.com";

/** Whether nobody at the café can read this address's mail, because the domain is somebody else's. */
export const isDemoAddress = (email: string): boolean =>
  email.trim().toLowerCase().endsWith(`@${DEMO_DOMAIN}`);

/** The domain that was set, or the demo's when nothing usable was. */
export function domainFrom(set: string | undefined): string {
  const domain = (set ?? "").trim().replace(/^@/, "").toLowerCase();
  return /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(domain) ? domain : DEMO_DOMAIN;
}

export const STAFF_DOMAIN = domainFrom(import.meta.env["VITE_STAFF_EMAIL_DOMAIN"]);

/** What was typed, without the café's own domain, which is already on the page. */
export function withoutDomain(typed: string, domain = STAFF_DOMAIN): string {
  const name = typed.trimEnd();
  return name.toLowerCase().endsWith(`@${domain}`) ? name.slice(0, -domain.length - 1) : typed;
}

export type StaffEmail =
  | { ok: true; email: string }
  /** "elsewhere" is a whole address with another domain, which some staff accounts have. */
  | { ok: false; why: "missing" | "wrong" | "elsewhere" };

/** The whole address for a username. */
export function staffEmail(typed: string, domain = STAFF_DOMAIN): StaffEmail {
  const name = withoutDomain(typed, domain).trim().toLowerCase();
  if (!name) return { ok: false, why: "missing" };
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(name)) return { ok: false, why: "elsewhere" };
  // The same characters an admin can invite, see `inviteTeamMember`.
  if (!/^[a-z0-9_'+-]+(\.[a-z0-9_'+-]+)*$/.test(name)) return { ok: false, why: "wrong" };
  return { ok: true, email: `${name}@${domain}` };
}
