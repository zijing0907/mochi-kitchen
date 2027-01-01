import { expect, it } from "vitest";

const files = import.meta.glob<string>("../lib/*.server.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});
/** Which other server files each of them loads. */
const needs = new Map(
  Object.entries(files).map(([path, code]) => [
    path.replace("../lib/", "").replace(".ts", ""),
    [...code.matchAll(/^import (?!type )[^;]*? from "(?:\.|@\/lib)\/([\w-]+\.server)";/gm)].map(
      ([, name]) => name!,
    ),
  ]),
);
const circleFrom = (file: string, path: string[] = []): string[] | undefined =>
  path.includes(file)
    ? [...path.slice(path.indexOf(file)), file]
    : needs
        .get(file)
        ?.map((next) => circleFrom(next, [...path, file]))
        .find(Boolean);

it("no server file loads itself through others, or one would start without what it needs", () => {
  expect(needs.size).toBeGreaterThan(20);
  expect([...needs.keys()].map((file) => circleFrom(file)).filter(Boolean)).toEqual([]);
});
