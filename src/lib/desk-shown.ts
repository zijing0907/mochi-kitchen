// Whose pages this browser tab shows, on a shared tablet: the session from their PIN until it is locked.
// It goes along with everything the staff pages ask, so a tab that still shows somebody who has left gets
// nothing any more. On its own it opens nothing, see `requireStaff`.
export const DESK_HEADER = "x-mochi-desk";

let shown: string | null = null;
export const deskShown = (): string | null => shown;
export const showDesk = (desk: string | null): void => {
  shown = desk;
};
