// What the staff pages' controls look like, all large enough for a finger.

const button =
  "inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-6 text-[1.05rem] font-bold whitespace-nowrap outline-hidden transition-[filter,background-color] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-55";
export const mainButton = `${button} bg-primary text-primary-foreground hover:brightness-95 active:brightness-90`;
export const plainButton = `${button} border border-line bg-card hover:bg-secondary/50`;
/** What a page offers next to its main button, or where that belongs to something else. */
export const outlineButton = `${button} border border-primary bg-card text-primary hover:bg-secondary/40`;
export const dangerButton = `${button} bg-destructive text-destructive-foreground hover:brightness-95 active:brightness-90`;
export const textButton =
  "inline-flex h-11 shrink-0 items-center gap-2 rounded-xl px-2 font-bold outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-55";

export const card = "rounded-2xl border border-line bg-card";
export const panelTitle = "text-[1.28rem] leading-tight font-extrabold tracking-tight";
export const fieldLabel = "block text-[1.05rem] font-bold";
export const field =
  "h-11.5 w-full min-w-0 rounded-xl border border-line text-[1.05rem] outline-hidden focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-primary";
/** Menus open outside the staff pages, so they bring the staff colours along. */
export const menu = "staff rounded-2xl border-line p-1.5 text-foreground shadow-lg";
export const menuItem = "min-h-11 rounded-xl px-3 text-base";
/** The bar's and the menu's own controls. */
export const quietButton =
  "flex h-11 items-center rounded-xl outline-hidden hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary/50";
