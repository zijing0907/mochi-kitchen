import { createHmac } from "node:crypto";

/**
 * What the database gets instead of a PIN. It needs the server's secret, so whoever sees everything that is
 * stored still cannot try out all PINs. With a new secret everybody sets up their PIN again.
 */
export const pinCode = (pin: string, secret = process.env["SUPABASE_SERVICE_ROLE_KEY"]!): string =>
  createHmac("sha256", secret).update(`staff pin ${pin}`).digest("hex");

/** Three keys in a straight line: rows, columns and diagonals, either way. */
const LINES = ["123", "456", "789", "147", "258", "369", "159", "357"].flatMap((line) => [
  line,
  [...line].reverse().join(""),
]);
/** Always the same step from one digit to the next, also from 9 on to 0: 111111, 456789, 135791. */
function stepOf(digits: string): number | null {
  const steps = [...digits]
    .slice(1)
    .map((digit, i) => (Number(digit) - Number(digits[i]) + 10) % 10);
  return new Set(steps).size === 1 ? steps[0]! : null;
}
/** 123, 987, 246 or 147: three keys that belong together on the keypad or in counting. */
const isLine = (half: string): boolean =>
  LINES.includes(half) || [0, 1, 2, 8, 9].includes(stepOf(half) ?? -1);

/** Whether many people would choose this, so it is among the first that anybody tries. */
export function isWeakPin(pin: string): boolean {
  const [head, tail] = [pin.slice(0, 3), pin.slice(3)];
  const [one = 0, two = 0, three = 0] = (pin.match(/../g) ?? []).map(Number);
  return (
    // 111111, 121212, 100000
    new Set(pin).size < 3 ||
    stepOf(pin) !== null ||
    // 482482, 482284, 448822
    head === tail ||
    head === [...tail].reverse().join("") ||
    /^(.)\1(.)\2(.)\3$/.test(pin) ||
    // 101112, 102030
    (two - one === three - two && [1, 10].includes(Math.abs(two - one))) ||
    // 123789, 147258
    (isLine(head) && isLine(tail))
  );
}

type Known = { dob: string | null; phone: string | null };
/** Whether it is their birthday or the end of their phone number, which colleagues may know. */
export function isPersonalPin(pin: string, { dob, phone }: Known): boolean {
  const [year = "", month = "", day = ""] = dob?.split("-") ?? [];
  const short = year.slice(2);
  const dates = [
    [day, month, short],
    [month, day, short],
    [short, month, day],
    [month, year],
    [year, month],
  ].map((parts) => parts.join(""));
  const digits = phone?.replace(/\D/g, "") ?? "";
  return (dob !== null && dates.includes(pin)) || (digits.length >= 6 && digits.endsWith(pin));
}
