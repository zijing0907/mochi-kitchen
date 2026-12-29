import type { I18n } from "./i18n";

/** What a guest who asked too often is told: when to try again, and whom to ask meanwhile. */
export const tooMany = (tn: I18n["tn"], minutes: number): string =>
  minutes <= 90 ? tn("tooManyMinutes", minutes) : tn("tooManyHours", Math.ceil(minutes / 60));
