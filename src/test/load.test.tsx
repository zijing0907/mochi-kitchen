import { onlineManager, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import { I18nProvider } from "@/lib/i18n";
import { ANSWER_MS, inTime, LOADING, READY, together, useLoad, type Load } from "@/lib/load";
import { getRouter } from "@/router";

import { holdTheClock, pass, tap } from "./app";

// How every page asks the server for something, with the app's own rules for trying again. What each
// page says about it is in `load-pages.test.tsx`.

const dishes = vi.fn<() => Promise<string[]>>();
function Dishes() {
  const query = useQuery({ queryKey: ["dishes"], queryFn: () => inTime(dishes()) });
  const load = useLoad(query);
  return (
    <>
      <LoadNote load={load} failed="The dishes could not be loaded." />
      <StaleNote load={load} />
      {load.state === "ready" && <p>{query.data?.join(", ") || "No dishes yet"}</p>}
    </>
  );
}
/** Opens a small page that shows a list, with the settings the real app has. */
const openDishes = async () => {
  const { queryClient } = getRouter().options.context;
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <Dishes />
      </I18nProvider>
    </QueryClientProvider>,
  );
  await pass(0);
  return queryClient;
};
const lost = new Error("No connection");
const FAILED = "The dishes could not be loaded.";

describe("something the app loads", () => {
  beforeEach(() => {
    holdTheClock();
    dishes.mockReset();
  });
  afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
  });

  it("is asked for twice more by itself, and then the customer can", async () => {
    dishes.mockRejectedValue(lost);
    await openDishes();
    expect(screen.getByText("Loading…")).toBeVisible();
    await pass(5_000);
    expect(dishes).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("alert")).toHaveTextContent(FAILED);

    dishes.mockResolvedValue(["Latte"]);
    tap("Try again");
    await pass(0);
    expect(screen.getByText("Latte")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows no problem at all when the second time works", async () => {
    dishes.mockRejectedValueOnce(lost).mockResolvedValue(["Latte"]);
    await openDishes();
    await pass(2_000);
    expect(screen.getByText("Latte")).toBeVisible();
  });

  it("is waited for 15 seconds and no longer, and not all over again", async () => {
    dishes.mockReturnValue(new Promise(() => {}));
    await openDishes();
    await pass(ANSWER_MS - 1_000);
    expect(screen.getByText("Loading…")).toBeVisible();
    await pass(1_500);
    expect(screen.getByRole("alert")).toHaveTextContent(FAILED);
    await pass(60_000);
    expect(dishes).toHaveBeenCalledTimes(1);
  });

  it("is not a problem when there is none", async () => {
    dishes.mockResolvedValue([]);
    await openDishes();
    expect(screen.getByText("No dishes yet")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stays when a later refresh does not work, with a word about it", async () => {
    dishes.mockResolvedValueOnce(["Latte"]).mockRejectedValue(lost);
    const client = await openDishes();
    void client.refetchQueries();
    await pass(5_000);
    expect(screen.getByText("Latte")).toBeVisible();
    expect(screen.getByTestId("load-stale")).toHaveTextContent("this may be out of date");

    dishes.mockResolvedValue(["Latte", "Mocha"]);
    tap("Try again");
    await pass(0);
    expect(screen.getByText("Latte, Mocha")).toBeVisible();
    expect(screen.queryByTestId("load-stale")).toBeNull();
  });

  it("waits for the connection, and then comes by itself", async () => {
    dishes.mockResolvedValue(["Latte"]);
    onlineManager.setOnline(false);
    await openDishes();
    expect(screen.getByRole("alert")).toHaveTextContent("You're offline.");
    expect(screen.queryByRole("button")).toBeNull();
    expect(dishes).not.toHaveBeenCalled();

    act(() => onlineManager.setOnline(true));
    await pass(0);
    expect(screen.getByText("Latte")).toBeVisible();
  });
});

describe("waiting for an answer", () => {
  beforeEach(() => void holdTheClock());

  it("passes on what comes, good or bad, and leaves no timer behind", async () => {
    await expect(inTime(Promise.resolve("Latte"))).resolves.toBe("Latte");
    await expect(inTime(Promise.reject(lost))).rejects.toBe(lost);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("things that are only useful together", () => {
  const as = (state: Load["state"], stale = false): Load => ({ state, stale, retry: vi.fn() });

  it.each<[string, Load["state"][], Load["state"]]>([
    ["all there", ["ready", "ready"], "ready"],
    ["one still on its way", ["ready", "loading"], "loading"],
    ["one waiting for the connection", ["loading", "offline"], "offline"],
    ["one that did not work", ["loading", "failed", "offline"], "failed"],
  ])("are as far as the last of them: %s", (_, states, result) => {
    expect(together(...states.map((state) => as(state))).state).toBe(result);
  });

  it("are asked for again only where that did not work", () => {
    const [there, broken, coming] = [as("ready"), as("failed"), as("loading")];
    together(there, broken, coming).retry();
    expect(broken.retry).toHaveBeenCalledTimes(1);
    expect(there.retry).not.toHaveBeenCalled();
    expect(coming.retry).not.toHaveBeenCalled();
  });

  it("may be out of date when one of them is", () => {
    expect(together(READY, as("ready", true)).stale).toBe(true);
    expect(together(READY, READY).stale).toBe(false);
    expect(together(READY, LOADING).state).toBe("loading");
  });
});
