/** This computer's own addresses in full: `localhost.example.com` is somewhere else. */
const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/?$/;

/**
 * The database tests make and delete people, orders and bills, and the project's own settings point
 * at the live café. So once one is switched on, nothing runs unless the database is on this computer.
 */
export function refuseLiveDatabase(env: Record<string, string | undefined>): void {
  if (!Object.keys(env).some((name) => name.endsWith("_DB_TEST") && env[name] === "1")) return;
  const wrong = [
    !LOCAL.test(env["SUPABASE_URL"] ?? "") && "SUPABASE_URL",
    !LOCAL.test(env["VITE_SUPABASE_URL"] || "http://localhost") && "VITE_SUPABASE_URL",
  ].filter(Boolean);
  if (wrong.length > 0) {
    throw new Error(
      `The database tests only run against a database on this computer. Point ${wrong.join(" and ")} at it.`,
    );
  }
}
