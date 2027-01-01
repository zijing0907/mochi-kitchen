import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useMatches,
  useRouter,
  useLocation,
  useNavigate,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { LangSwitch } from "@/components/LangSwitch";
import { Splash } from "@/components/Splash";
import { NotificationProvider } from "@/lib/use-notifications";
import { DiningNotice } from "@/components/DiningNotice";
import { LinkBillSheet } from "@/components/LinkBillSheet";
import { OrderModeSheet } from "@/components/OrderModeSheet";
import { TabBar } from "@/components/TabBar";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider, useAuth } from "@/lib/auth";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { keepKitchen, KITCHEN_PAGE, useIsKitchen } from "@/lib/kitchen-mode";
import { StoreProvider, useStore } from "@/lib/store";

function NotFoundComponent() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">{t("pageMissing")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t("pageMissingHint")}</p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t("goHome")}
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Shown in place of the whole app, its language provider included, so it brings its own. */
function ErrorComponent(props: ErrorComponentProps) {
  return (
    <I18nProvider>
      <ErrorMessage {...props} />
    </I18nProvider>
  );
}

function ErrorMessage({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const { t } = useI18n();
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{t("pageBroken")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("pageBrokenHint")}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t("tryAgain")}
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {t("goHome")}
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  // Pages carry the visitor's sign-in state, so they must never be shared from a cache.
  headers: () => ({ "Cache-Control": "private, no-store" }),
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Mochi's Little Kitchen" },
      {
        name: "description",
        content:
          "A cosy bear café and bakery: order coffee, tea and fresh bakes for pick-up, delivery or express.",
      },
      { name: "author", content: "Lovable" },
      { property: "og:title", content: "Mochi's Little Kitchen" },
      {
        property: "og:description",
        content:
          "A cosy bear café and bakery: order coffee, tea and fresh bakes for pick-up, delivery or express.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@Lovable" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@500;600;700;800&family=Nunito:wght@400;600;700;800&family=Patrick+Hand&family=ZCOOL+KuaiLe&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

/** The page on screen. It starts afresh when a member leaves, so nothing they typed stays on it. */
function Page() {
  const { pageKey } = useStore();
  return <Outlet key={pageKey} />;
}

/** Leads every address back to the kitchen's display, for as long as this browser is one. */
function KitchenGuard() {
  const { pathname } = useLocation();
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const held = useIsKitchen() && pathname !== KITCHEN_PAGE;
  // Nobody is there any more: the tablet is locked, or whoever it was has signed out.
  const over = pathname === "/staff/lock" || (pathname === "/staff/login" && ready && !user);
  useEffect(() => {
    if (!held) return;
    if (over) keepKitchen(false);
    else if (pathname !== "/staff/login")
      void navigate({ to: KITCHEN_PAGE, replace: true, ignoreBlocker: true });
  }, [held, over, pathname, navigate]);
  return null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const { pathname } = useLocation();
  // The launch screen welcomes customers; the café's own people go straight to work.
  const [splash, setSplash] = useState(() => !pathname.startsWith("/staff"));
  const closeSplash = useCallback(() => setSplash(false), []);
  const scroller = useRef<HTMLElement>(null);

  // The café's own side has the whole screen. Everything else is the phone app in its frame.
  const wide = useMatches({
    select: (open) =>
      open.some((m) => m.routeId === "/_authenticated" || m.routeId.startsWith("/staff/")),
  });

  // Each tab opens at its top, like switching pages in a phone app.
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <AuthProvider>
          <KitchenGuard />
          <StoreProvider>
            <NotificationProvider>
              {wide ? (
                <>
                  <Outlet />
                  <Toaster position="top-center" />
                </>
              ) : (
                <div className="min-h-dvh bg-stage sm:flex sm:items-center sm:justify-center sm:py-6 print:block print:min-h-0 print:bg-white print:py-0">
                  <div
                    id="phone-frame"
                    className="relative mx-auto flex h-dvh w-full max-w-[430px] flex-col overflow-hidden bg-background sm:h-[min(880px,calc(100dvh-3rem))] sm:rounded-[2.25rem] sm:shadow-phone"
                  >
                    <main
                      ref={scroller}
                      id="app-scroll"
                      className="no-scrollbar relative flex-1 overflow-y-auto"
                    >
                      {/* Required: nested routes render here. Removing its <Outlet /> breaks all child routes. */}
                      <Page />
                    </main>
                    <TabBar />
                    <DiningNotice />
                    <LangSwitch />
                    {splash ? <Splash onDone={closeSplash} /> : <OrderModeSheet />}
                    {!splash && <LinkBillSheet />}
                    <Toaster position="top-center" />
                  </div>
                </div>
              )}
            </NotificationProvider>
          </StoreProvider>
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
