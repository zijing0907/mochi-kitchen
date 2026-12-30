import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import type { StaffRole } from "@/lib/staff";

// Throwaway people for the database tests. Never point these at the live café.
const quiet = { auth: { persistSession: false, autoRefreshToken: false } };
let cached: SupabaseClient<Database> | undefined;
export const db = () =>
  (cached ??= createClient<Database>(
    process.env["SUPABASE_URL"]!,
    process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
    quiet,
  ));
/** What a browser has: the public key, and a sign-in only after signing in. */
export const browser = () =>
  createClient<Database>(
    process.env["SUPABASE_URL"]!,
    process.env["SUPABASE_PUBLISHABLE_KEY"]!,
    quiet,
  );

export function must<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error) throw new Error(JSON.stringify(result.error));
  return result.data as NonNullable<T>;
}

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type: string, data: number[]) => [
  ...u32(data.length),
  ...[...type].map((c) => c.charCodeAt(0)),
  ...data,
  ...u32(0),
];
/** A tiny picture, with only what the upload reads from a chosen file. */
export function photo(): File {
  const bytes = new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk("IHDR", [...u32(8), ...u32(8), 8, 2, 0, 0, 0]),
    ...chunk("IDAT", [1, 2, 3]),
    ...chunk("IEND", []),
  ]);
  return { size: bytes.length, arrayBuffer: async () => bytes.buffer } as unknown as File;
}

const accounts: string[] = [];
const guests: string[] = [];
const addresses: string[] = [];
export const PASSWORD = "Throwaway-1234";
export const newAddress = (name = "test") => {
  const email = `${name}.${crypto.randomUUID().slice(0, 12)}@example.test`;
  addresses.push(email);
  return email;
};
export const newGuest = () => {
  const id = crypto.randomUUID();
  guests.push(id);
  return id;
};

/** The name a guest's notices are kept under, as the database scrambles it. */
export const scrambled = (guest: string) => createHash("sha256").update(guest).digest("hex");

export type Person = { id: string; email: string; client: SupabaseClient<Database> };

/** Signed up and confirmed through the emailed link, as a real customer does. */
export async function confirmed(email = newAddress()): Promise<Person> {
  const link = await db().auth.admin.generateLink({ type: "signup", email, password: PASSWORD });
  if (link.error) throw link.error;
  const client = browser();
  const done = await client.auth.verifyOtp({
    token_hash: link.data.properties.hashed_token,
    type: "signup",
  });
  if (done.error || !done.data.user) throw done.error ?? new Error("no user");
  accounts.push(done.data.user.id);
  return { id: done.data.user.id, email, client };
}

/** Signed up with someone's address, but never opened the emailed link. */
export async function unconfirmed(email = newAddress()): Promise<Person> {
  const made = await db().auth.admin.createUser({ email, password: PASSWORD });
  if (made.error) throw made.error;
  accounts.push(made.data.user.id);
  return { id: made.data.user.id, email, client: browser() };
}

/** What the sign-in service stores when "Confirm email" is switched off: confirmed, without any proof. */
export async function waved(email = newAddress()): Promise<Person> {
  const made = await db().auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (made.error) throw made.error;
  accounts.push(made.data.user.id);
  const client = browser();
  const signedIn = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signedIn.error) throw signedIn.error;
  return { id: made.data.user.id, email, client };
}

/** What the app does on every sign-in. */
export const join = async (
  person: { id: string },
  email: string,
  name = "Test",
  extra: Record<string, unknown> = {},
) =>
  must(
    (await db().rpc("ensure_member", {
      p_user_id: person.id,
      p_email: email,
      p_name: name,
      ...extra,
    })) as { data: unknown; error: unknown },
  );

/** At work at a branch, or as an admin everywhere, as an invitation would have it. */
export async function atWork(role: StaffRole, branchId?: string, name = "Test"): Promise<Person> {
  const person = await confirmed();
  await join(person, person.email, name);
  await place(person, role, branchId, name);
  return person;
}
export async function place(
  person: { id: string },
  role: StaffRole,
  branchId?: string,
  name = "Test",
): Promise<void> {
  const nobody = null as unknown as string;
  const { error } = await db().rpc("place_staff", {
    p_user_id: person.id,
    p_name: name,
    p_role: role,
    p_branch_id: branchId ?? nobody,
    p_by: nobody,
  });
  if (error) throw new Error(error.message);
}

export async function rolesOf(id: string): Promise<string[]> {
  const rows = must(await db().from("user_roles").select("role").eq("user_id", id));
  return rows.map((r) => r.role).sort();
}

/** A request that names several hundred rows would be too long, so they go a hundred at a time. */
const parts = (values: string[]) =>
  Array.from({ length: Math.ceil(values.length / 100) }, (_, i) =>
    values.slice(i * 100, (i + 1) * 100),
  );

/** Removes everything the tests made. */
export async function forget(): Promise<void> {
  // Names of tables that only exist once the new migrations are applied are skipped when missing.
  const loose = db() as unknown as SupabaseClient;
  const clear = async (table: string, column: string, values: string[]) => {
    for (const part of parts(values)) {
      const r = await loose.from(table).delete().in(column, part);
      if (r.error && !["PGRST205", "42P01"].includes(r.error.code))
        throw new Error(`${table}: ${r.error.message}`);
    }
  };
  const orders: string[] = [];
  const files: string[] = [];
  for (const [column, ids] of [
    ...parts(accounts).map((ids) => ["user_id", ids] as const),
    ...parts(guests).map((tokens) => ["guest_token", tokens] as const),
  ]) {
    const made = must(await db().from("orders").select("id").in(column, ids));
    orders.push(...made.map((o) => o.id));
    const sent = must(await db().from("support_attachments").select("object_path").in(column, ids));
    files.push(...sent.map((f) => f.object_path));
  }
  if (files.length > 0) await db().storage.from("support-attachments").remove(files);
  await clear("order_payments", "order_id", orders);
  for (const table of ["support_attachments", "support_tickets", "support_feedback"]) {
    await clear(table, "user_id", accounts);
    await clear(table, "guest_token", guests);
  }
  for (const table of ["points_ledger", "reward_redemptions", "membership_history"]) {
    await clear(table, "user_id", accounts);
  }
  await clear("orders", "id", orders);
  await clear("dining_sessions", "guest_token", guests);
  await clear("notifications", "guest_token_hash", guests.map(scrambled));
  for (const table of [
    "dining_sessions",
    "notifications",
    "announcement_reads",
    "coupons",
    "delivery_addresses",
    "user_roles",
    "staff_members",
    "account_erasures",
  ]) {
    await clear(table, "user_id", accounts);
  }
  await clear("profiles", "id", accounts);
  await clear("role_invites", "email", addresses);
  for (const id of accounts) await db().auth.admin.deleteUser(id);
}
