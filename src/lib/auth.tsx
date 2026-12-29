import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";

import { useI18n } from "./i18n";
import { inTime } from "./load";
import { joinMember } from "./member.functions";

export type AuthUser = {
  id: string;
  email: string | null;
  /** Whether they can sign in with a password, and not only with Google or Lovable. */
  hasPassword: boolean;
};

type Auth = {
  /** null for a guest. */
  user: AuthUser | null;
  /** False until the browser has confirmed whether someone is signed in. */
  ready: boolean;
};

const AuthContext = createContext<Auth | null>(null);

/** The one place that follows sign-in and sign-out. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const words = useRef(t);
  words.current = t;
  const [session, setSession] = useState<AuthUser | null>(null);
  const [checked, setChecked] = useState(false);
  const [joined, setJoined] = useState<string | null>(null);

  // The sign-in session lives in this browser, so it is read after hydration.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, current) => {
      const next = current?.user
        ? {
            id: current.user.id,
            email: current.user.email ?? null,
            hasPassword: current.user.app_metadata?.providers?.includes("email") ?? true,
          }
        : null;
      setSession((prev) =>
        prev?.id === next?.id &&
        prev?.email === next?.email &&
        prev?.hasPassword === next?.hasPassword
          ? prev
          : next,
      );
      setChecked(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // A member is only shown as signed in once their profile exists (welcome coupons, invited roles).
  const sessionId = session?.id ?? null;
  useEffect(() => {
    if (!sessionId) {
      setJoined(null);
      return;
    }
    let cancelled = false;
    const join = async () => {
      if ((await inTime(joinMember())) !== "erased") return true;
      // This account was deleted, perhaps on another phone: nobody is signed in with it any more.
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) throw error;
      toast(words.current("accountWasDeleted"));
      return false;
    };
    void join()
      .catch((error: unknown) => {
        console.error("Could not set up the member", error);
        return true;
      })
      .then((stays) => {
        if (stays && !cancelled) setJoined(sessionId);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const isMember = sessionId !== null && joined === sessionId;
  const id = isMember ? sessionId : null;
  const email = isMember ? (session?.email ?? null) : null;
  const hasPassword = isMember && session?.hasPassword === true;
  const ready = checked && (sessionId === null || isMember);

  // A new member's data is loaded fresh; a departing member's data is forgotten.
  const previous = useRef(id);
  useEffect(() => {
    if (previous.current === id) return;
    const hadUser = previous.current !== null;
    previous.current = id;
    if (hadUser) queryClient.clear();
    else void queryClient.invalidateQueries();
  }, [id, queryClient]);

  const value = useMemo<Auth>(
    () => ({ user: id ? { id, email, hasPassword } : null, ready }),
    [id, email, hasPassword, ready],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Signs the member out of this browser and forgets their data. */
export async function signOut(queryClient: QueryClient): Promise<void> {
  await queryClient.cancelQueries();
  queryClient.clear();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/** Asks for the member's password once more. When it is right, they have signed in just now. */
export async function confirmPassword(
  email: string,
  password: string,
): Promise<"right" | "wrong" | "failed"> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (!error) return "right";
  return error.code === "invalid_credentials" ? "wrong" : "failed";
}

/** Asks the sign-in service to email a link that leads to `/reset-password`. */
export const askPasswordLink = (email: string) =>
  supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/reset-password`,
  });

/** Emails the member a link to choose a new password. */
export async function sendPasswordLink(email: string): Promise<boolean> {
  const { error } = await askPasswordLink(email);
  return !error;
}

const RETURN_KEY = "mochi.returnTo";
/** Remembers where to go back to while a provider's sign-in page is open. */
export function rememberReturn(path: ReturnPath): void {
  window.sessionStorage.setItem(RETURN_KEY, path);
}
export function takeReturn(): ReturnPath | null {
  const saved = safePath(window.sessionStorage.getItem(RETURN_KEY));
  window.sessionStorage.removeItem(RETURN_KEY);
  return saved;
}

export function useAuth(): Auth {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

const RETURN_PATHS = [
  "/menu",
  "/me",
  "/orders",
  "/bill",
  "/staff",
  "/membership",
  "/profile",
  "/points",
  "/rewards",
  "/coupons",
  "/delivery-address",
  "/stores",
  "/",
] as const;
export type ReturnPath = (typeof RETURN_PATHS)[number];

/** Only this app's own pages are kept as a place to return to after sign-in. */
export function safePath(path: string | null | undefined): ReturnPath | null {
  return RETURN_PATHS.find((p) => p === path) ?? null;
}
