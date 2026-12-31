import type { DeviceKind, DeviceModel } from "@/lib/device";
import type { Key } from "@/lib/i18n";

// The words of a shared tablet's pages, each kept in one place.

/** Why an email and password did not do it. */
export const IDENTITY_SAYS: Record<string, Key> = {
  wrong: "staffWrongLogin",
  unconfirmed: "staffUnconfirmed",
  denied: "notAtThisBranch",
  tooMany: "staffTooMany",
  too_many: "pinTooMany",
  offline: "staffOffline",
};
export const identitySays = (result: string): Key => IDENTITY_SAYS[result] ?? "staffFailed";

/** What somebody would call it: "This iPad is ready". */
export const MODEL_NAME: Record<DeviceModel, Key> = {
  ipad: "thisIpad",
  android: "thisTablet",
  computer: "thisComputer",
  phone: "thisPhone",
  other: "thisOther",
};
export const KIND_NAME: Record<DeviceKind, Key> = {
  counter: "kindCounter",
  kitchen: "kindKitchen",
  tablet: "kindTablet",
};
