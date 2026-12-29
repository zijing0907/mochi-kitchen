import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { retryLoad } from "./lib/load";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: retryLoad },
      // Without a connection a form fails at once and says so. The default holds it back: "Sending…" for
      // ever, and then sent by itself later, when the customer has long moved on.
      mutations: { networkMode: "always" },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    // Off: pages scroll inside the phone frame, and __root.tsx opens each tab at its top.
    scrollRestoration: false,
    // Lets Query own freshness; set caching defaults on the QueryClient, not the router.
    defaultPreloadStaleTime: 0,
  });

  return router;
};
