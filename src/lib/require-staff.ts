import { createMiddleware } from "@tanstack/react-start";

import { DESK_HEADER, deskShown } from "./desk-shown";
import { whoAsks } from "./staff-request.server";

/**
 * For every staff server function: finds out for whom it works. On a shared tablet that is who is at it,
 * for the pages of that session only, and never somebody's own sign-in, should one be left there. Anywhere
 * else it is who is signed in. What they may do is asked in the same step as doing it, see `may`.
 */
export const requireStaff = createMiddleware({ type: "function" })
  .client(({ next }) => {
    const desk = deskShown();
    return next({ headers: desk ? { [DESK_HEADER]: desk } : {} });
  })
  .server(async ({ next }) => next({ context: await whoAsks() }));
