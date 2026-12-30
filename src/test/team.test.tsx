import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Branch } from "@/lib/pickup";
import {
  compareRoles,
  STAFF_ROLES,
  type BranchRole,
  type Permission,
  type StaffRole,
  type Team,
  type TeamInvite,
  type TeamMember,
} from "@/lib/staff";

import {
  ADMIN,
  fake,
  klcc,
  MEMBER,
  open,
  OTHER_MEMBER,
  ringBell,
  settle,
  staffAt,
  tap,
  ttdi,
  worksAs,
} from "./app";
import { makeOrder } from "./staff-data";

const TEAM = "/staff/team";
const INVITATIONS = `${TEAM}?tab=invitations`;
const DAY = 86_400_000;
const idOf = (name: string) =>
  `00000000-0000-4000-8000-${[...name]
    .map((c) => c.charCodeAt(0).toString(16))
    .join("")
    .slice(0, 12)
    .padEnd(12, "0")}`;
type At = [Branch, BranchRole, active?: boolean];
const member = (name: string, places: At[], over: Partial<TeamMember> = {}): TeamMember => ({
  userId: idOf(name),
  name,
  email: `${name.toLowerCase().replace(" ", ".")}@example.test`,
  version: 1,
  admin: false,
  waiting: false,
  places: places.map(([branch, role, active = true]) => ({ branchId: branch.id, role, active })),
  ...over,
});
const invite = (name: string, over: Partial<TeamInvite> = {}): TeamInvite => ({
  id: idOf(name),
  name,
  email: `${name.toLowerCase().replace(" ", ".")}@example.test`,
  role: "cashier",
  branchId: klcc.id,
  expiresAt: Date.now() + 3 * DAY,
  ...over,
});

const aisha = member("Aisha", [[klcc, "manager"]], { userId: MEMBER });
const arif = member("Arif", [[klcc, "kitchen"]]);
const hana = member("Hana Lim", [
  [klcc, "cashier"],
  [ttdi, "manager"],
]);
const jiaWei = member("Jia Wei", [[klcc, "cashier"]]);
const daniel = member("Daniel", [[klcc, "cashier", false]]);
const priya = member("Priya", [[ttdi, "kitchen"]]);
const boss = member("Mochi Tan", [], { admin: true, userId: OTHER_MEMBER });
/** Arif after somebody else changed something about him. */
const arifNow = (role: BranchRole, active = true) =>
  member("Arif", [[klcc, role, active]], { version: 2 });
const farah = () => invite("Farah", { role: "kitchen", expiresAt: Date.now() - DAY });

const setTeam = (members: TeamMember[], invites: TeamInvite[] = []) => {
  fake.team = { members, invites } satisfies Team;
};
const asManager = () => worksAs({ ...staffAt([klcc, "manager"]), name: "Aisha" });
const asAdmin = () => worksAs(ADMIN, OTHER_MEMBER);

const rows = () => screen.queryAllByTestId("team-entry").map((entry) => entry.textContent);
const row = (name: string) => screen.getByRole("link", { name: new RegExp(`^${name}`) });
const pick = async (name: string) => {
  fireEvent.click(row(name));
  await settle();
};
type Tab = "Members" | "Invitations";
const tab = (name: Tab) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
const openTab = async (name: Tab) => {
  fireEvent.click(tab(name));
  await settle();
};
const counts = () => [tab("Members"), tab("Invitations")].map((one) => one.textContent);
const search = () => screen.getByLabelText("Search name or email");
const lookFor = (text: string) => fireEvent.change(search(), { target: { value: text } });

const details = () => within(screen.getByTestId("staff-details"));
const button = (name: string) => details().getByRole("button", { name });
const field = (label: string) => details().getByLabelText<HTMLSelectElement>(label);
const choose = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const options = (label: string) =>
  [...field(label).options].filter((option) => !option.disabled).map((option) => option.text);
/** The field for the role, which says so when another one is picked. */
const role = () => details().getByLabelText<HTMLSelectElement>(/^(New role|Role)$/);
const pickRole = (next: StaffRole) => fireEvent.change(role(), { target: { value: next } });
/** Menus open with the keyboard here: this browser has no pointer. */
const more = async (name: string) => {
  fireEvent.keyDown(button("More actions"), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name }));
  await settle();
};
const save = async () => {
  fireEvent.click(button("Save changes"));
  await settle();
};
const sent = () => fake.saveStaff.mock.lastCall![0].data;

const WORDS: Record<Permission, string> = {
  orders: "Manage orders",
  kitchen: "Start preparing",
  payments: "Take payments",
  tables: "View tables and bills",
  support: "Help customers",
  refunds: "Approve refunds",
  reports: "View branch reports",
  team: "Manage team",
};
const answerIs = (allowed: boolean) => (allowed ? "Allowed" : "Restricted");
const table = () => within(details().getByRole("table"));
const cells = (line: HTMLElement) => [...line.children].map((cell) => cell.textContent);
const columns = () => cells(table().getAllByRole("row")[0]!);
const lines = () => table().getAllByRole("row").slice(1).map(cells);
/** What is marked as different from now. */
const marked = () =>
  table()
    .getAllByRole("row")
    .filter((line) => line.hasAttribute("data-changed"))
    .map((line) => cells(line)[0]);
/** What the last column allows. */
const allowed = () =>
  lines()
    .filter((line) => line.at(-1) === "Allowed")
    .map(([words]) => words);

const question = () => within(screen.getByRole("alertdialog"));
const answer = async (name: string) => {
  fireEvent.click(question().getByRole("button", { name }));
  await settle();
};
const chooseBranch = async (name: string) => {
  fireEvent.keyDown(screen.getByTestId("staff-branch"), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: new RegExp(`^${name}`) }));
  await settle();
};
const filterBy = async (name: string) => {
  fireEvent.keyDown(screen.getByRole("button", { name: "Filter by role or status" }), {
    key: "Enter",
  });
  fireEvent.click(await screen.findByRole("menuitemradio", { name }));
  await settle();
};
/** Two taps on the same thing, before the page can show anything new. */
const tapTwice = async (name: string) => {
  const twice = button(name);
  act(() => {
    twice.click();
    twice.click();
  });
  await settle();
};
/** The server takes its time, until the test gives the answer. An error is one that never came. */
const later = (what: typeof fake.saveStaff) => {
  let give = (_: unknown) => {};
  what.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        give = (value) => (value instanceof Error ? reject(value) : resolve(value));
      }),
  );
  return async (value: unknown) => {
    give(value);
    await settle();
  };
};

beforeEach(() => {
  fake.branches = [klcc, ttdi];
  asManager();
  setTeam([aisha, arif, daniel, hana, jiaWei, priya], [invite("Nadia"), farah()]);
});

describe("the team list", () => {
  it("shows who works at the branch, with yourself after the others, and then who left", async () => {
    await open(TEAM);
    expect(rows()).toEqual([
      expect.stringMatching(/Arif.*Kitchen staff$/),
      expect.stringMatching(/Hana Lim.*Cashier$/),
      expect.stringMatching(/Jia Wei.*Cashier$/),
      expect.stringMatching(/Aisha.*You.*Branch manager$/),
      expect.stringMatching(/Daniel.*Cashier.*Inactive$/),
    ]);
    expect(counts()).toEqual(["Members5", "Invitations2"]);
  });

  it("keeps invitations in a list of their own, with their status and last day", async () => {
    const page = await open(TEAM);
    await openTab("Invitations");
    const invited = [
      expect.stringMatching(/Nadia.*Cashier.*Invited.*until 18 Jun$/),
      expect.stringMatching(/Farah.*Kitchen staff.*Expired.*14 Jun$/),
    ];
    expect(rows()).toEqual(invited);
    expect(page.url()).toBe(INVITATIONS);
    // The address opens it again.
    await open(INVITATIONS);
    expect(rows()).toEqual(invited);
    expect(tab("Invitations")).toHaveAttribute("aria-pressed", "true");
    await openTab("Members");
    expect(rows()).toHaveLength(5);
  });

  it("says so when nobody is invited", async () => {
    setTeam([aisha, arif]);
    await open(INVITATIONS);
    expect(counts()).toEqual(["Members2", "Invitations0"]);
    expect(screen.getByText("No invitations right now.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    expect(screen.queryByTestId("staff-details")).toBeNull();
  });

  it("shows an admin everyone, and where they work", async () => {
    setTeam([boss, hana, priya, member("Old Timer", [], { waiting: true })]);
    asAdmin();
    await open(TEAM);
    expect(rows()).toEqual([
      expect.stringMatching(/Hana Lim.*Cashier\s· Branch manager.*2 branches$/),
      expect.stringMatching(/Priya.*Kitchen staff.*TTDI$/),
      expect.stringMatching(/Mochi Tan.*You.*Admin$/),
      expect.stringMatching(/Old Timer.*Staff.*No branch yet$/),
    ]);
    await chooseBranch("TTDI");
    expect(rows()).toEqual([
      expect.stringMatching(/Hana Lim.*Branch manager$/),
      expect.stringMatching(/Priya.*Kitchen staff$/),
    ]);
  });

  it("finds someone by name or email, and says in which list", async () => {
    await open(TEAM);
    lookFor("HANA");
    expect(rows()).toEqual([expect.stringMatching(/Hana Lim/)]);
    expect(counts()).toEqual(["Members1", "Invitations0"]);
    lookFor(" nadia@example");
    expect(screen.getByText("No one matches.")).toBeVisible();
    expect(counts()).toEqual(["Members0", "Invitations1"]);
    await openTab("Invitations");
    expect(rows()).toEqual([expect.stringMatching(/Nadia/)]);
  });

  it("can be narrowed to a role and a status, and shown whole again", async () => {
    await open(TEAM);
    await filterBy("Cashier");
    expect(rows()).toHaveLength(3);
    await filterBy("Inactive");
    expect(rows()).toEqual([expect.stringMatching(/Daniel/)]);
    // The role counts for invitations too. Their status is another one.
    await openTab("Invitations");
    expect(rows()).toEqual([expect.stringMatching(/Nadia/)]);
    await filterBy("Expired");
    expect(rows()).toEqual([]);
    tap("Clear filters");
    expect(counts()).toEqual(["Members5", "Invitations2"]);
  });

  it("stays as it is while people are opened", async () => {
    await open(TEAM);
    lookFor("a");
    await filterBy("Cashier");
    const list = row("Hana Lim").closest("ul")!;
    list.scrollTop = 40;
    await pick("Jia Wei");
    await pick("Daniel");
    expect(search()).toHaveValue("a");
    expect(rows()).toHaveLength(3);
    // It is still the same list, not a new one that starts at the top.
    expect(row("Hana Lim").closest("ul")).toBe(list);
    expect(list.scrollTop).toBe(40);
  });

  it("says so when it could not be loaded, and tries again", async () => {
    fake.trouble.set("team", "fails");
    await open(TEAM);
    expect(await screen.findByRole("alert")).toHaveTextContent("Mochi couldn't load the team.");
    expect(rows()).toEqual([]);
    fake.trouble.clear();
    tap("Try again");
    await waitFor(() => expect(rows()).toHaveLength(5));
  });

  it("says that it is still on its way, and when nobody is there", async () => {
    fake.trouble.set("team", "silent");
    await open(TEAM);
    expect(screen.getByText("Loading…")).toBeVisible();
    fake.trouble.clear();
    setTeam([]);
    await open(TEAM);
    expect((await screen.findAllByText("No one is on the team here yet."))[0]).toBeVisible();
  });

  it("is only for managers and admins", async () => {
    worksAs(staffAt([klcc, "cashier"], [ttdi, "manager"]));
    await open(TEAM);
    expect(screen.getByText("This page isn't part of your role at this branch.")).toBeVisible();
    expect(rows()).toEqual([]);
    // Where they are the manager, it is.
    await chooseBranch("TTDI");
    expect(rows()).toHaveLength(2);
  });

  it("is there in Chinese too", async () => {
    await open(TEAM);
    tap("Switch language");
    expect(screen.getByRole("heading", { name: "团队角色与权限" })).toBeVisible();
    expect(rows()[0]).toMatch(/Arif.*厨房员工$/);
    expect(rows()[3]).toMatch(/Aisha.*我.*分店经理$/);
    choose("角色", "cashier");
    expect(details().getByRole("status")).toHaveTextContent(/厨房员工.*收银员.*保存后立即生效/);
    expect(details().getByText("新增 4 项")).toBeVisible();
    expect(columns()).toEqual(["权限", "当前", "保存后"]);
    expect(button("保存更改")).toBeEnabled();
  });
});

describe("someone's details", () => {
  it("open with the first person who can be changed, and with whoever is picked", async () => {
    const page = await open(TEAM);
    expect(details().getByRole("heading", { name: "Arif" })).toBeVisible();
    await pick("Jia Wei");
    expect(details().getByRole("heading", { name: "Jia Wei" })).toBeVisible();
    expect(details().getByText("jia.wei@example.test")).toBeVisible();
    expect(details().getByText("Active")).toBeVisible();
    expect(row("Jia Wei")).toHaveAttribute("aria-current");
    expect(row("Arif")).not.toHaveAttribute("aria-current");
    expect(page.url()).toBe(`${TEAM}?who=${jiaWei.userId}`);
  });

  it("let a manager give only the roles below their own, at their branch", async () => {
    await open(TEAM);
    expect(options("Role")).toEqual(["Cashier", "Kitchen staff"]);
    expect(field("Branch")).toHaveValue("KLCC");
    expect(field("Branch")).toHaveAttribute("readonly");
    expect(field("Branch")).toHaveAccessibleDescription("Only admins can reassign branches");
  });

  it("save a new role, and show it at once", async () => {
    fake.saveStaff.mockImplementation(async () => {
      setTeam([aisha, arifNow("cashier")]);
      return "saved";
    });
    await open(TEAM);
    expect(button("Save changes")).toBeDisabled();
    expect(button("Discard")).toBeDisabled();
    pickRole("cashier");
    await save();
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(fake.saveStaff).toHaveBeenCalledTimes(1);
    expect(sent()).toEqual({
      userId: arif.userId,
      version: 1,
      role: "cashier",
      active: true,
      branchId: klcc.id,
    });
    expect(row("Arif")).toHaveTextContent("Cashier");
    expect(field("Role")).toHaveValue("cashier");
    expect(details().getByText("Current permissions")).toBeVisible();
    expect(columns()).toEqual(["Permission", "Current"]);
    expect(button("Save changes")).toBeDisabled();
  });

  it("are saved once, however often that is tapped", async () => {
    const reply = later(fake.saveStaff);
    await open(TEAM);
    pickRole("cashier");
    await tapTwice("Save changes");
    expect(fake.saveStaff).toHaveBeenCalledTimes(1);
    expect(button("Save changes")).toHaveAttribute("aria-busy", "true");
    for (const name of ["Save changes", "Discard", "More actions"]) {
      expect(button(name)).toBeDisabled();
    }
    expect(role()).toBeDisabled();
    // Another try after that is a new one.
    await reply("failed");
    await save();
    expect(fake.saveStaff).toHaveBeenCalledTimes(2);
  });

  it("put everything back with Discard, or when the old role is picked again", async () => {
    await open(TEAM);
    pickRole("cashier");
    expect(details().getByText("Unsaved changes")).toBeVisible();
    fireEvent.click(button("Discard"));
    expect(field("Role")).toHaveValue("kitchen");
    expect(details().queryByText("Unsaved changes")).toBeNull();
    pickRole("cashier");
    pickRole("kitchen");
    expect(button("Save changes")).toBeDisabled();
    expect(details().queryByText("Unsaved changes")).toBeNull();
  });

  it("switch someone off after asking, and on again", async () => {
    await open(TEAM);
    await more("Deactivate");
    expect(question().getByText("Deactivate Arif?")).toBeVisible();
    await answer("Cancel");
    expect(fake.saveStaff).not.toHaveBeenCalled();
    await more("Deactivate");
    await answer("Deactivate");
    expect(sent()).toEqual({
      userId: arif.userId,
      version: 1,
      role: "kitchen",
      active: false,
      branchId: klcc.id,
    });

    await pick("Daniel");
    expect(details().getByText("Inactive")).toBeVisible();
    await more("Activate");
    expect(sent()).toEqual({
      userId: daniel.userId,
      version: 1,
      role: "cashier",
      active: true,
      branchId: klcc.id,
    });
  });

  it("switch someone off as they are, not with a role that is only picked", async () => {
    await open(TEAM);
    pickRole("cashier");
    await more("Deactivate");
    expect(question().getByText("What you changed for Arif isn't saved yet.")).toBeVisible();
    await answer("Discard");
    await answer("Deactivate");
    expect(sent()).toMatchObject({ role: "kitchen", active: false });
  });

  it.each([
    ["their own", aisha, "You can't change your own access."],
    [
      "another manager's",
      member("Farid", [[klcc, "manager"]]),
      "Only an admin can change this person.",
    ],
  ])("only show %s access to a manager", async (_, who, says) => {
    setTeam([aisha, who, arif]);
    await open(`${TEAM}?who=${who.userId}`);
    expect(details().getByText(says)).toBeVisible();
    expect(field("Role")).toHaveAttribute("readonly");
    expect(allowed()).toHaveLength(8);
    expect(details().queryAllByRole("button")).toEqual([]);
  });

  it.each([
    ["forbidden", "Your role doesn't allow this.", "kitchen"],
    ["own", "You can't change your own access.", "kitchen"],
    ["not_found", "This person isn't on the team any more.", "kitchen"],
    ["changed", "Someone else changed this person first. Here is the latest.", "kitchen"],
    // What was picked is still there for another try.
    [
      "ask_admin",
      "They also work at another branch, or are invited there. Please ask an admin.",
      "cashier",
    ],
    ["failed", "That didn't work. Please try again.", "cashier"],
  ])("say why nothing was saved: %s", async (result, says, then) => {
    fake.saveStaff.mockResolvedValue(result);
    await open(TEAM);
    pickRole("cashier");
    await save();
    expect(await screen.findByText(says)).toBeInTheDocument();
    expect(role()).toHaveValue(then);
  });

  it("close at once for someone who may not manage the team any more", async () => {
    fake.saveStaff.mockImplementation(async () => {
      worksAs({ ...staffAt([klcc, "cashier"]), name: "Aisha" });
      return "forbidden";
    });
    await open(TEAM);
    pickRole("cashier");
    await save();
    expect(
      await screen.findByText("This page isn't part of your role at this branch."),
    ).toBeVisible();
    expect(rows()).toEqual([]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("offer less at once to an admin who is only a manager from now on", async () => {
    asAdmin();
    fake.saveStaff.mockImplementation(async () => {
      worksAs({ ...staffAt([klcc, "manager"]), name: "Mochi Tan" }, OTHER_MEMBER);
      return "forbidden";
    });
    await open(TEAM);
    await chooseBranch("KLCC");
    await pick("Arif");
    pickRole("manager");
    await save();
    await answer("Change role");
    expect(options("Role")).toEqual(["Cashier", "Kitchen staff"]);
    expect(field("Branch")).toHaveAttribute("readonly");
  });

  it.each([
    [true, "That didn't work. Please try again."],
    [false, "No connection. Check the Wi-Fi and try again."],
  ])("keep what was picked when no answer comes (online: %s)", async (online, says) => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
    fake.saveStaff.mockRejectedValue(new Error("No connection"));
    await open(TEAM);
    pickRole("cashier");
    await save();
    expect(await screen.findByText(says)).toBeInTheDocument();
    expect(role()).toHaveValue("cashier");
    expect(button("Save changes")).toBeEnabled();
  });

  it("do not save over what someone else changed in the meantime", async () => {
    await open(TEAM);
    pickRole("cashier");
    setTeam([aisha, arifNow("kitchen", false)]);
    await ringBell();
    expect(details().getByRole("alert")).toHaveTextContent(
      "Someone else just changed this person.",
    );
    expect(button("Save changes")).toBeDisabled();
    fireEvent.click(button("Show the latest"));
    expect(details().getByText("Inactive")).toBeVisible();
    expect(field("Role")).toHaveValue("kitchen");
    expect(details().queryByRole("alert")).toBeNull();
  });

  it("have nothing left to save once someone else did the same", async () => {
    await open(TEAM);
    pickRole("cashier");
    setTeam([aisha, arifNow("cashier"), jiaWei]);
    await ringBell();
    expect(field("Role")).toHaveValue("cashier");
    expect(button("Save changes")).toBeDisabled();
    await pick("Jia Wei");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("what someone may do", () => {
  it("is what their role allows now, as long as no other is picked", async () => {
    await open(TEAM);
    expect(details().getByText("Current permissions")).toBeVisible();
    expect(columns()).toEqual(["Permission", "Current"]);
    // Each line says it in words too, not only with a colour.
    expect(lines()).toEqual(
      compareRoles("kitchen", "kitchen").map(({ permission, now }) => [
        WORDS[permission],
        answerIs(now),
      ]),
    );
    expect(marked()).toEqual([]);
    expect(fake.saveStaff).not.toHaveBeenCalled();
  });

  it("is shown for another role before it is saved: from which to which, and from when on", async () => {
    await open(TEAM);
    pickRole("cashier");
    expect(details().getByRole("status")).toHaveTextContent(
      /^Kitchen staff→CashierEffective immediately after saving$/,
    );
    expect(details().getByText("Permission changes")).toBeVisible();
    expect(field("New role")).toHaveValue("cashier");
  });

  // Straight from the rules that a test compares with the database, so no number is written down here.
  it.each([null, ...STAFF_ROLES])(
    "is compared for every role they could get instead of: %s",
    async (now) => {
      asAdmin();
      const places: At[] = now === null || now === "admin" ? [] : [[klcc, now]];
      setTeam([boss, member("Arif", places, { admin: now === "admin", waiting: now === null })]);
      await open(TEAM);
      for (const next of STAFF_ROLES.filter((one) => one !== now)) {
        pickRole(next);
        const all = compareRoles(now, next);
        const other = all.filter((one) => one.now !== one.then);
        const same = all.filter((one) => one.now === one.then);
        expect(columns()).toEqual(["Permission", "Current", "After saving"]);
        expect(lines()).toEqual(
          [...other, ...same].map((one) => [
            WORDS[one.permission],
            answerIs(one.now),
            answerIs(one.then),
          ]),
        );
        expect(marked()).toEqual(other.map((one) => WORDS[one.permission]));

        const added = other.filter((one) => one.then).length;
        const removed = other.length - added;
        const pills = [/^\d+ added$/, /^\d+ removed$/, "No changes"].map(
          (words) => details().queryByText(words)?.textContent ?? null,
        );
        expect(pills).toEqual([
          added > 0 ? `${added} added` : null,
          removed > 0 ? `${removed} removed` : null,
          other.length === 0 ? "No changes" : null,
        ]);
      }
    },
  );

  it("is nothing while they are inactive, whatever role they have or get", async () => {
    await open(TEAM);
    await pick("Daniel");
    expect(details().getByText(/^Inactive here: nothing is allowed/)).toBeVisible();
    expect(columns()).toEqual(["Permission", "Current", "Once active"]);
    expect(lines().map(([, now]) => now)).toEqual(Array(8).fill("Restricted"));
    expect(allowed()).toHaveLength(5);
    pickRole("kitchen");
    expect(details().getByRole("status")).toHaveTextContent("Effective once they're activated");
    expect(allowed()).toEqual(["Start preparing"]);
    // Another role does not switch them on again.
    await save();
    expect(sent()).toMatchObject({ role: "kitchen", active: false });
  });
});

describe("what an admin changes", () => {
  beforeEach(() => {
    asAdmin();
    setTeam([boss, aisha, arif, hana, member("Old Timer", [], { waiting: true })]);
  });

  it("asks before giving away more than a branch's daily work", async () => {
    await open(TEAM);
    await pick("Arif");
    expect(options("Role")).toEqual(["Cashier", "Kitchen staff", "Branch manager", "Admin"]);
    pickRole("manager");
    await save();
    expect(question().getByText("Kitchen staff → Branch manager")).toBeVisible();
    expect(question().getByText(/^Branch managers approve refunds/)).toBeVisible();
    await answer("Cancel");
    expect(fake.saveStaff).not.toHaveBeenCalled();

    pickRole("admin");
    expect(field("Branch")).toHaveValue("All branches");
    expect(details().getByText("Applies to every branch")).toBeVisible();
    await save();
    expect(question().getByText(/^Admins can do everything/)).toBeVisible();
    await answer("Change role");
    expect(sent()).toEqual({
      userId: arif.userId,
      version: 1,
      role: "admin",
      active: true,
      branchId: null,
    });
  });

  it("is never their own access", async () => {
    await open(TEAM);
    await pick("Mochi Tan");
    expect(details().getByText("You can't change your own access.")).toBeVisible();
    expect(field("Role")).toHaveAttribute("readonly");
    expect(details().queryAllByRole("button")).toEqual([]);
  });

  it("asks before taking a manager's role away", async () => {
    await open(TEAM);
    await pick("Aisha");
    pickRole("cashier");
    await save();
    expect(question().getByText(/^What the new role doesn't allow stops at once/)).toBeVisible();
    await answer("Change role");
    expect(fake.saveStaff).toHaveBeenCalledTimes(1);
  });

  it("is about one branch at a time, with the role someone has there", async () => {
    await open(TEAM);
    await pick("Hana Lim");
    expect(options("Branch")).toEqual(["KLCC", "TTDI"]);
    expect(field("Role")).toHaveValue("cashier");
    expect(details().getByText("Applies to KLCC only · Works also at TTDI")).toBeVisible();
    choose("Branch", ttdi.id);
    expect(field("Role")).toHaveValue("manager");
    expect(details().getByText("Applies to TTDI only · Works also at KLCC")).toBeVisible();

    // What was picked was meant for that branch, so another one asks first.
    pickRole("kitchen");
    choose("Branch", klcc.id);
    expect(question().getByText("What you changed for Hana Lim isn't saved yet.")).toBeVisible();
    await answer("Keep editing");
    expect(field("Branch")).toHaveValue(ttdi.id);
    expect(role()).toHaveValue("kitchen");
    choose("Branch", klcc.id);
    await answer("Discard");
    expect(field("Branch")).toHaveValue(klcc.id);
    expect(field("Role")).toHaveValue("cashier");
    expect(fake.saveStaff).not.toHaveBeenCalled();
  });

  it("adds someone to another branch", async () => {
    await open(TEAM);
    await pick("Arif");
    choose("Branch", ttdi.id);
    expect(details().getByText(/^They don't work at this branch yet/)).toBeVisible();
    expect(allowed()).toEqual([]);
    pickRole("cashier");
    expect(details().getByRole("status")).toHaveTextContent(/^No role here→Cashier/);
    await save();
    expect(sent()).toEqual({
      userId: arif.userId,
      version: 1,
      role: "cashier",
      active: true,
      branchId: ttdi.id,
    });
  });

  it("gives a branch to someone from before staff had them", async () => {
    await open(TEAM);
    await pick("Old Timer");
    expect(details().getByText("No branch yet")).toBeVisible();
    pickRole("kitchen");
    expect(button("Save changes")).toBeDisabled();
    choose("Branch", klcc.id);
    await save();
    expect(sent()).toMatchObject({ role: "kitchen", active: true, branchId: klcc.id });
  });

  it.each([
    ["Only at KLCC", { role: "cashier", active: false, branchId: klcc.id }],
    ["At every branch", { role: "admin", active: false, branchId: null }],
  ])("switches someone off: %s", async (where, change) => {
    await open(TEAM);
    await pick("Hana Lim");
    await more("Deactivate");
    await answer(where);
    expect(sent()).toEqual({ userId: hana.userId, version: 1, ...change });
  });
});

describe("changes that are not saved yet", () => {
  const change = async () => {
    const page = await open(TEAM);
    pickRole("cashier");
    return page;
  };
  const asks = () =>
    expect(question().getByText("What you changed for Arif isn't saved yet.")).toBeVisible();

  it("are not lost by going to someone else", async () => {
    await change();
    await pick("Jia Wei");
    asks();
    await answer("Keep editing");
    expect(details().getByRole("heading", { name: "Arif" })).toBeVisible();
    expect(role()).toHaveValue("cashier");

    await pick("Jia Wei");
    await answer("Discard");
    expect(details().getByRole("heading", { name: "Jia Wei" })).toBeVisible();
    await pick("Arif");
    expect(field("Role")).toHaveValue("kitchen");
  });

  it("are not lost by opening the invitations", async () => {
    await change();
    await openTab("Invitations");
    asks();
    await answer("Keep editing");
    expect(rows()).toHaveLength(5);
    await openTab("Invitations");
    await answer("Discard");
    expect(rows()).toHaveLength(2);
  });

  it("are not lost by going to another page", async () => {
    const page = await change();
    fireEvent.click(screen.getByRole("link", { name: "Orders" }));
    await settle();
    asks();
    expect(page.url()).toBe(TEAM);
    await answer("Discard");
    expect(page.url()).toBe("/staff/orders");
  });

  it("stay as they are while the list is searched, or an order is looked at", async () => {
    fake.staffOrders = [makeOrder({ pickupNo: "P052" })];
    const page = await change();
    lookFor("hana");
    expect(rows()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "1 new order" }));
    fireEvent.click(await screen.findByRole("link", { name: /P052/ }));
    await settle();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    const order = within(screen.getByRole("dialog", { name: "Order details" }));
    fireEvent.click(order.getByRole("button", { name: "Close" }));
    await settle();
    expect(page.url()).toBe(TEAM);
    expect(details().getByRole("heading", { name: "Arif" })).toBeVisible();
    expect(role()).toHaveValue("cashier");
  });

  it("are not lost by switching the branch", async () => {
    worksAs({ ...staffAt([klcc, "manager"], [ttdi, "manager"]), name: "Aisha" });
    await change();
    await chooseBranch("TTDI");
    asks();
    await answer("Keep editing");
    expect(screen.getByTestId("staff-branch")).toHaveTextContent("KLCC");
    await chooseBranch("TTDI");
    await answer("Discard");
    expect(rows()).toEqual([expect.stringMatching(/Hana Lim/), expect.stringMatching(/Priya/)]);
  });

  it("are not lost by signing out", async () => {
    await change();
    const leave = async () => {
      fireEvent.keyDown(screen.getByTestId("staff-account"), { key: "Enter" });
      fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
      await settle();
    };
    await leave();
    asks();
    await answer("Keep editing");
    expect(fake.session).not.toBeNull();
    await leave();
    await answer("Discard");
    await waitFor(() => expect(fake.session).toBeNull());
  });

  it("do not hold up anyone after they are saved", async () => {
    await change();
    await save();
    await pick("Jia Wei");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(details().getByRole("heading", { name: "Jia Wei" })).toBeVisible();
  });
});

describe("on a phone", () => {
  beforeEach(() => vi.stubGlobal("innerWidth", 390));
  afterEach(() => vi.unstubAllGlobals());
  const goBack = async () => {
    fireEvent.click(details().getByRole("link", { name: "Back" }));
    await settle();
  };
  const closed = () => expect(screen.queryByTestId("staff-details")).toBeNull();

  it("the list comes first, and someone's details are a page of their own", async () => {
    const page = await open(TEAM);
    expect(rows()).toHaveLength(5);
    closed();
    await pick("Jia Wei");
    expect(details().getByRole("heading", { name: "Jia Wei" })).toBeVisible();
    expect(page.url()).toBe(`${TEAM}?who=${jiaWei.userId}`);
    await goBack();
    closed();
    expect(page.url()).toBe(TEAM);
    // The phone's own back button does the same.
    await pick("Arif");
    page.back();
    await settle();
    closed();
    expect(page.url()).toBe(TEAM);
  });

  it("the way back from an invitation leads to the invitations", async () => {
    const page = await open(INVITATIONS);
    closed();
    await pick("Nadia");
    await goBack();
    closed();
    expect(page.url()).toBe(INVITATIONS);
    expect(rows()).toHaveLength(2);
  });

  it("the way back asks before it loses what is not saved", async () => {
    await open(TEAM);
    await pick("Arif");
    pickRole("cashier");
    await goBack();
    await answer("Keep editing");
    expect(role()).toHaveValue("cashier");
    await goBack();
    await answer("Discard");
    closed();
  });
});

describe("an invitation", () => {
  it("says for what and until when it is good, and what they will be able to do", async () => {
    await open(INVITATIONS);
    expect(details().getByRole("heading", { name: "Nadia" })).toBeVisible();
    expect(details().getByText("Invited")).toBeVisible();
    expect(details().getByText(/^Invited until 18 Jun, /)).toBeVisible();
    expect(details().getByText(/They join once they sign in/)).toBeVisible();
    for (const [label, value] of [
      ["Branch", "KLCC"],
      ["Role", "Cashier"],
    ] as const) {
      expect(field(label)).toHaveValue(value);
      expect(field(label)).toHaveAttribute("readonly");
    }
    expect(columns()).toEqual(["Permission", "Once they join"]);
    expect(allowed()).toHaveLength(5);
    await pick("Farah");
    expect(details().getByText("Expired")).toBeVisible();
    expect(details().getByText(/^Expired on 14 Jun, /)).toBeVisible();
    expect(details().queryByText(/They join once/)).toBeNull();
    expect(allowed()).toEqual(["Start preparing"]);
  });

  it("can be cancelled, which leaves the others on the screen", async () => {
    await open(INVITATIONS);
    setTeam([aisha, arif], [farah()]);
    await tapTwice("Cancel invitation");
    expect(await screen.findByText("Invitation cancelled")).toBeInTheDocument();
    expect(fake.cancelInvite.mock.calls).toEqual([[{ data: { id: idOf("Nadia") } }]]);
    expect(rows()).toEqual([expect.stringMatching(/Farah/)]);
    expect(details().getByRole("heading", { name: "Farah" })).toBeVisible();
  });

  it("that was used in the meantime needs no cancelling", async () => {
    fake.cancelInvite.mockResolvedValue("not_found");
    await open(INVITATIONS);
    const nadia = member("Nadia", [[klcc, "cashier"]]);
    setTeam([aisha, arif, nadia]);
    fireEvent.click(button("Cancel invitation"));
    await settle();
    expect(counts()).toEqual(["Members3", "Invitations0"]);
    expect(screen.queryByText("That didn't work. Please try again.")).toBeNull();
  });

  it("can be sent again after it ran out", async () => {
    await open(INVITATIONS);
    await pick("Farah");
    await tapTwice("Invite again");
    expect(fake.inviteStaff.mock.calls).toEqual([
      [
        {
          data: {
            name: "Farah",
            email: "farah@example.test",
            role: "kitchen",
            branchId: klcc.id,
            again: true,
          },
        },
      ],
    ]);
  });

  it("stays when no answer comes, for another try", async () => {
    fake.cancelInvite.mockRejectedValueOnce(new Error("No connection"));
    await open(INVITATIONS);
    fireEvent.click(button("Cancel invitation"));
    expect(await screen.findByText("That didn't work. Please try again.")).toBeInTheDocument();
    fireEvent.click(button("Cancel invitation"));
    await settle();
    expect(fake.cancelInvite).toHaveBeenCalledTimes(2);
  });

  it("to be a manager is only for an admin to change", async () => {
    setTeam([aisha, arif], [invite("Nadia", { role: "manager" })]);
    await open(INVITATIONS);
    expect(details().getByText(/Only an admin can change this person/)).toBeVisible();
    expect(details().queryAllByRole("button")).toEqual([]);
  });
});

describe("inviting someone", () => {
  const dialog = () => within(screen.getByRole("dialog"));
  const send = async () => {
    fireEvent.click(dialog().getByRole("button", { name: "Invite" }));
    await settle();
  };
  const fill = (label: string, value: string) =>
    fireEvent.change(dialog().getByLabelText(label), { target: { value } });
  const start = async () => {
    await open(TEAM);
    tap("Invite member");
    await screen.findByRole("dialog");
  };
  const fillIn = () => {
    fill("Staff name", " Siti ");
    fill("Work email", "siti@example.test");
    fill("Role", "cashier");
  };

  it("keeps an invitation for a manager's own branch", async () => {
    await start();
    expect(dialog().getByLabelText("Branch")).toHaveValue("KLCC");
    fillIn();
    await send();
    expect(fake.inviteStaff).toHaveBeenCalledWith({
      data: {
        name: "Siti",
        email: "siti@example.test",
        role: "cashier",
        branchId: klcc.id,
        again: false,
      },
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      await screen.findByText("Invitation saved. Please tell them to sign in with this email."),
    ).toBeInTheDocument();
  });

  it("asks for what is missing, one thing at a time", async () => {
    asAdmin();
    await start();
    const says = async (words: string, label: string) => {
      await send();
      expect(dialog().getByRole("alert")).toHaveTextContent(words);
      expect(dialog().getByLabelText(label)).toHaveFocus();
      expect(dialog().getByLabelText(label)).toBeInvalid();
    };
    await says("Enter their name.", "Staff name");
    fill("Staff name", "Siti");
    await says("Enter their whole email address.", "Work email");
    fill("Work email", "siti");
    await says("Enter their whole email address.", "Work email");
    fill("Work email", "siti@example.test");
    await says("Choose a role", "Role");
    fill("Role", "manager");
    await says("Choose a branch", "Branch");
    fill("Branch", ttdi.id);
    expect(dialog().queryByRole("alert")).toBeNull();
    expect(fake.inviteStaff).not.toHaveBeenCalled();
    await send();
    expect(fake.inviteStaff.mock.lastCall![0].data).toMatchObject({
      role: "manager",
      branchId: ttdi.id,
    });
  });

  it("needs no branch for an admin", async () => {
    asAdmin();
    await start();
    fillIn();
    fill("Role", "admin");
    expect(dialog().getByLabelText("Branch")).toHaveValue("All branches");
    expect(dialog().getByText(/^Admins can do everything/)).toBeVisible();
    await send();
    expect(fake.inviteStaff.mock.lastCall![0].data).toMatchObject({
      role: "admin",
      branchId: null,
    });
  });

  it("does not replace an open invitation without being told to", async () => {
    fake.inviteStaff.mockResolvedValueOnce("duplicate");
    await start();
    fillIn();
    await send();
    expect(dialog().getByRole("alert")).toHaveTextContent(
      "There's an open invitation for this email already.",
    );
    fireEvent.click(dialog().getByRole("button", { name: "Replace it" }));
    await settle();
    expect(fake.inviteStaff.mock.calls.map(([{ data }]) => data.again)).toEqual([false, true]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["already", "They're on the team already."],
    ["inactive", "They're on the team here, but inactive."],
    ["ask_admin", "They also work at another branch, or are invited there."],
    ["demo", "Addresses at @mochi.com are only for the demo."],
    ["forbidden", "Your role doesn't allow this."],
    ["failed", "That didn't work. Please try again."],
  ])("says why it did not work, and keeps what was typed: %s", async (result, says) => {
    fake.inviteStaff.mockResolvedValue(result);
    await start();
    fillIn();
    await send();
    expect(dialog().getByRole("alert")).toHaveTextContent(says);
    expect(dialog().getByLabelText("Work email")).toHaveValue("siti@example.test");
    // The note is about what was there; it goes with the next change.
    fill("Work email", "siti2@example.test");
    expect(dialog().queryByRole("alert")).toBeNull();
  });

  it("keeps what was typed when the connection fails", async () => {
    fake.inviteStaff.mockRejectedValue(new Error("No connection"));
    await start();
    fillIn();
    await send();
    expect(dialog().getByRole("alert")).toHaveTextContent("That didn't work. Please try again.");
    expect(dialog().getByLabelText("Staff name")).toHaveValue(" Siti ");
  });

  it("is sent once, and can be tried again with what was typed in the meantime", async () => {
    const reply = later(fake.inviteStaff);
    await start();
    fillIn();
    const invitation = dialog().getByRole("button", { name: "Invite" });
    act(() => {
      invitation.click();
      invitation.click();
    });
    await settle();
    fill("Work email", "siti2@example.test");
    expect(invitation).toBeDisabled();
    await reply(new Error("No connection"));
    expect(dialog().getByRole("alert")).toHaveTextContent("That didn't work. Please try again.");
    await send();
    expect(fake.inviteStaff.mock.calls.map(([{ data }]) => data.email)).toEqual([
      "siti@example.test",
      "siti2@example.test",
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ends for someone who may not manage the team any more", async () => {
    fake.inviteStaff.mockImplementation(async () => {
      worksAs({ ...staffAt([klcc, "cashier"]), name: "Aisha" });
      return "forbidden";
    });
    await start();
    fillIn();
    await send();
    expect(
      await screen.findByText("This page isn't part of your role at this branch."),
    ).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says when they can start right away", async () => {
    fake.inviteStaff.mockResolvedValue("granted");
    await start();
    fillIn();
    await send();
    expect(await screen.findByText("Done. They can start right away.")).toBeInTheDocument();
  });
});
