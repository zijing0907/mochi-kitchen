import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Branch } from "@/lib/pickup";
import type { BranchRole, Team, TeamInvite, TeamMember } from "@/lib/staff";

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
const details = () => within(screen.getByTestId("staff-details"));
const button = (name: string | RegExp) => details().getByRole("button", { name });
const field = (label: string) => details().getByLabelText<HTMLSelectElement>(label);
const choose = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const options = (label: string) =>
  [...field(label).options].filter((option) => !option.disabled).map((option) => option.text);
const allowed = () =>
  details()
    .getAllByRole("listitem")
    .filter((item) => item.textContent.endsWith("Allowed"))
    .map((item) => item.textContent.replace("Allowed", ""));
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
/** Menus open with the keyboard here: this browser has no pointer. */
const filterBy = async (name: string) => {
  fireEvent.keyDown(screen.getByRole("button", { name: "Filter by role or status" }), {
    key: "Enter",
  });
  fireEvent.click(await screen.findByRole("menuitemradio", { name }));
  await settle();
};

beforeEach(() => {
  fake.branches = [klcc, ttdi];
  asManager();
  setTeam(
    [aisha, arif, daniel, hana, jiaWei, priya],
    [invite("Nadia"), invite("Farah", { role: "kitchen", expiresAt: Date.now() - DAY })],
  );
});

describe("the team list", () => {
  it("shows who works at the branch, then who is invited, then who left", async () => {
    await open(TEAM);
    expect(rows()).toEqual([
      expect.stringMatching(/Aisha.*Branch manager$/),
      expect.stringMatching(/Arif.*Kitchen staff$/),
      expect.stringMatching(/Hana Lim.*Cashier$/),
      expect.stringMatching(/Jia Wei.*Cashier$/),
      expect.stringMatching(/Nadia.*Cashier.*Invited$/),
      expect.stringMatching(/Farah.*Kitchen staff.*Expired$/),
      expect.stringMatching(/Daniel.*Cashier.*Inactive$/),
    ]);
    // Members only: whoever is invited is not there yet.
    expect(screen.getByTestId("team-count")).toHaveTextContent("5");
  });

  it("shows an admin everyone, and where they work", async () => {
    setTeam([boss, hana, priya, member("Old Timer", [], { waiting: true })]);
    asAdmin();
    await open(TEAM);
    expect(rows()).toEqual([
      expect.stringMatching(/Mochi Tan.*Admin$/),
      expect.stringMatching(/Hana Lim.*Cashier\s· Branch manager.*2 branches$/),
      expect.stringMatching(/Priya.*Kitchen staff.*TTDI$/),
      expect.stringMatching(/Old Timer.*Staff.*No branch yet$/),
    ]);
    await chooseBranch("TTDI");
    expect(rows()).toEqual([
      expect.stringMatching(/Hana Lim.*Branch manager$/),
      expect.stringMatching(/Priya.*Kitchen staff$/),
    ]);
  });

  it.each([
    ["a name", "HANA", /Hana Lim/],
    ["an email", "jia.wei@", /Jia Wei/],
  ])("finds someone by %s", async (_, text, who) => {
    await open(TEAM);
    fireEvent.change(screen.getByLabelText("Search staff"), { target: { value: text } });
    expect(rows()).toEqual([expect.stringMatching(who)]);
  });

  it("can be narrowed to a role and a status, and shown whole again", async () => {
    await open(TEAM);
    await filterBy("Cashier");
    expect(rows()).toHaveLength(4);
    await filterBy("Invited");
    expect(rows()).toEqual([expect.stringMatching(/Nadia/)]);
    await filterBy("Kitchen staff");
    expect(rows()).toEqual([expect.stringMatching(/Farah/)]);
    await filterBy("Inactive");
    expect(rows()).toEqual([]);
    expect(screen.getByText("No one matches.")).toBeVisible();
    tap("Clear filters");
    expect(rows()).toHaveLength(7);
  });

  it("says so when it could not be loaded, and tries again", async () => {
    fake.trouble.set("team", "fails");
    await open(TEAM);
    expect(await screen.findByRole("alert")).toHaveTextContent("Mochi couldn't load the team.");
    expect(rows()).toEqual([]);
    fake.trouble.clear();
    tap("Try again");
    await waitFor(() => expect(rows()).toHaveLength(7));
  });

  it("says that it is still on its way, and when nobody is there", async () => {
    fake.trouble.set("team", "silent");
    await open(TEAM);
    expect(screen.getByText("Loading…")).toBeVisible();
    fake.trouble.clear();
    setTeam([]);
    await open(TEAM);
    expect(await screen.findByText("No one is on the team here yet.")).toBeVisible();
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
    expect(screen.getByRole("heading", { name: "员工角色" })).toBeVisible();
    expect(rows()[1]).toMatch(/Arif.*厨房员工$/);
    expect(details().getByText("仅适用于KLCC", { exact: false })).toBeVisible();
    expect(details().getByRole("button", { name: "保存更改" })).toBeDisabled();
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

  it("are a page of their own on a phone, which the back button closes", async () => {
    vi.stubGlobal("innerWidth", 390);
    const page = await open(TEAM);
    await pick("Jia Wei");
    page.back();
    await settle();
    expect(page.url()).toBe(TEAM);
    vi.unstubAllGlobals();
  });

  it("show what the role may do, and follow the role that is picked", async () => {
    await open(TEAM);
    expect(allowed()).toEqual(["Prepare orders"]);
    expect(details().getByText("Applies to KLCC only")).toBeVisible();
    choose("Role", "cashier");
    expect(allowed()).toEqual([
      "Manage orders",
      "Take payments",
      "View tables and bills",
      "Help customers",
    ]);
    // Each of them says it in words too, not only with a colour.
    expect(details().getAllByText("Restricted")).toHaveLength(4);
    expect(fake.saveStaff).not.toHaveBeenCalled();
  });

  it("let a manager give only the roles below their own, at their branch", async () => {
    await open(TEAM);
    expect(options("Role")).toEqual(["Cashier", "Kitchen staff"]);
    expect(field("Branch")).toHaveValue("KLCC");
    expect(field("Branch")).toHaveAttribute("readonly");
  });

  it("save a new role, and show it at once", async () => {
    fake.saveStaff.mockImplementation(async () => {
      setTeam([
        aisha,
        {
          ...arif,
          version: 2,
          places: [{ branchId: klcc.id, role: "cashier" as const, active: true }],
        },
      ]);
      return "saved";
    });
    await open(TEAM);
    expect(button("Save changes")).toBeDisabled();
    choose("Role", "cashier");
    fireEvent.click(button("Save changes"));
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    await settle();
    expect(fake.saveStaff).toHaveBeenCalledTimes(1);
    expect(fake.saveStaff).toHaveBeenCalledWith({
      data: { userId: arif.userId, version: 1, role: "cashier", active: true, branchId: klcc.id },
    });
    expect(row("Arif")).toHaveTextContent("Cashier");
    expect(field("Role")).toHaveValue("cashier");
    expect(button("Save changes")).toBeDisabled();
  });

  it("put everything back with Cancel, or when the old role is picked again", async () => {
    await open(TEAM);
    choose("Role", "cashier");
    fireEvent.click(button("Cancel"));
    expect(field("Role")).toHaveValue("kitchen");
    choose("Role", "cashier");
    choose("Role", "kitchen");
    expect(button("Save changes")).toBeDisabled();
  });

  it("switch someone off after asking, and on again", async () => {
    await open(TEAM);
    fireEvent.click(button("Deactivate"));
    expect(question().getByText("Deactivate Arif?")).toBeVisible();
    await answer("Cancel");
    expect(fake.saveStaff).not.toHaveBeenCalled();
    fireEvent.click(button("Deactivate"));
    await answer("Deactivate");
    expect(fake.saveStaff).toHaveBeenLastCalledWith({
      data: { userId: arif.userId, version: 1, role: "kitchen", active: false, branchId: klcc.id },
    });

    await pick("Daniel");
    expect(details().getByText("Inactive")).toBeVisible();
    fireEvent.click(button("Activate"));
    await settle();
    expect(fake.saveStaff).toHaveBeenLastCalledWith({
      data: { userId: daniel.userId, version: 1, role: "cashier", active: true, branchId: klcc.id },
    });
  });

  it("do not switch someone on again by changing their role", async () => {
    await open(TEAM);
    await pick("Daniel");
    choose("Role", "kitchen");
    fireEvent.click(button("Save changes"));
    await settle();
    expect(fake.saveStaff.mock.lastCall![0].data).toMatchObject({ role: "kitchen", active: false });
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
  ])("say why nothing was saved: %s", async (result, says, role) => {
    fake.saveStaff.mockResolvedValue(result);
    await open(TEAM);
    choose("Role", "cashier");
    fireEvent.click(button("Save changes"));
    expect(await screen.findByText(says)).toBeInTheDocument();
    await settle();
    expect(field("Role")).toHaveValue(role);
  });

  it("keep what was picked when the connection fails", async () => {
    fake.saveStaff.mockRejectedValue(new Error("No connection"));
    await open(TEAM);
    choose("Role", "cashier");
    fireEvent.click(button("Save changes"));
    expect(await screen.findByText("That didn't work. Please try again.")).toBeInTheDocument();
    expect(field("Role")).toHaveValue("cashier");
    expect(button("Save changes")).toBeEnabled();
  });

  it("do not save over what someone else changed in the meantime", async () => {
    await open(TEAM);
    choose("Role", "cashier");
    setTeam([
      aisha,
      {
        ...arif,
        version: 2,
        places: [{ branchId: klcc.id, role: "kitchen" as const, active: false }],
      },
    ]);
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
    choose("Role", "manager");
    fireEvent.click(button("Save changes"));
    expect(question().getByText("Kitchen staff → Branch manager")).toBeVisible();
    expect(question().getByText(/^Branch managers approve refunds/)).toBeVisible();
    await answer("Cancel");
    expect(fake.saveStaff).not.toHaveBeenCalled();

    choose("Role", "admin");
    expect(field("Branch")).toHaveValue("All branches");
    expect(details().getByText("Applies to every branch")).toBeVisible();
    expect(allowed()).toHaveLength(8);
    fireEvent.click(button("Save changes"));
    expect(question().getByText(/^Admins can do everything/)).toBeVisible();
    await answer("Change role");
    expect(fake.saveStaff).toHaveBeenCalledWith({
      data: { userId: arif.userId, version: 1, role: "admin", active: true, branchId: null },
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
    choose("Role", "cashier");
    fireEvent.click(button("Save changes"));
    expect(question().getByText(/^What the new role doesn't allow stops at once/)).toBeVisible();
    await answer("Change role");
    expect(fake.saveStaff).toHaveBeenCalledTimes(1);
  });

  it("is about one branch at a time, with the role someone has there", async () => {
    await open(TEAM);
    await pick("Hana Lim");
    expect(options("Branch")).toEqual(["KLCC", "TTDI"]);
    expect(field("Role")).toHaveValue("cashier");
    choose("Branch", ttdi.id);
    expect(field("Role")).toHaveValue("manager");
    expect(details().getByText("Applies to TTDI only")).toBeVisible();
    // The other branch's role would be lost from view, so that waits.
    choose("Role", "kitchen");
    expect(field("Branch")).toBeDisabled();
  });

  it("adds someone to another branch", async () => {
    await open(TEAM);
    await pick("Arif");
    choose("Branch", ttdi.id);
    expect(details().getByText(/^They don't work at this branch yet/)).toBeVisible();
    expect(allowed()).toEqual([]);
    choose("Role", "cashier");
    fireEvent.click(button("Save changes"));
    await settle();
    expect(fake.saveStaff).toHaveBeenCalledWith({
      data: { userId: arif.userId, version: 1, role: "cashier", active: true, branchId: ttdi.id },
    });
  });

  it("gives a branch to someone from before staff had them", async () => {
    await open(TEAM);
    await pick("Old Timer");
    expect(details().getByText("No branch yet")).toBeVisible();
    choose("Role", "kitchen");
    expect(button("Save changes")).toBeDisabled();
    choose("Branch", klcc.id);
    fireEvent.click(button("Save changes"));
    await settle();
    expect(fake.saveStaff.mock.lastCall![0].data).toMatchObject({
      role: "kitchen",
      active: true,
      branchId: klcc.id,
    });
  });

  it.each([
    ["Only at KLCC", { role: "cashier", active: false, branchId: klcc.id }],
    ["At every branch", { role: "admin", active: false, branchId: null }],
  ])("switches someone off: %s", async (where, change) => {
    await open(TEAM);
    await pick("Hana Lim");
    fireEvent.click(button("Deactivate"));
    await answer(where);
    expect(fake.saveStaff.mock.lastCall![0].data).toEqual({
      userId: hana.userId,
      version: 1,
      ...change,
    });
  });
});

describe("changes that are not saved yet", () => {
  const change = async () => {
    const page = await open(TEAM);
    choose("Role", "cashier");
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
    expect(field("Role")).toHaveValue("cashier");

    await pick("Jia Wei");
    await answer("Discard");
    expect(details().getByRole("heading", { name: "Jia Wei" })).toBeVisible();
    await pick("Arif");
    expect(field("Role")).toHaveValue("kitchen");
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

  it("stay as they are while an order is looked at", async () => {
    fake.staffOrders = [makeOrder({ pickupNo: "P052" })];
    const page = await change();
    fireEvent.click(screen.getByRole("button", { name: "1 new order" }));
    fireEvent.click(await screen.findByRole("link", { name: /P052/ }));
    await settle();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    const order = within(screen.getByRole("dialog", { name: "Order details" }));
    fireEvent.click(order.getByRole("button", { name: "Close" }));
    await settle();
    expect(page.url()).toBe(TEAM);
    expect(field("Role")).toHaveValue("cashier");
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
    fireEvent.click(button("Save changes"));
    await settle();
    await pick("Jia Wei");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(details().getByRole("heading", { name: "Jia Wei" })).toBeVisible();
  });
});

describe("an invitation", () => {
  it("says until when it is good, and what they will be able to do", async () => {
    await open(TEAM);
    await pick("Nadia");
    expect(details().getByText(/^Invited until 18 Jun/)).toBeVisible();
    expect(details().getByText(/They join once they sign in/)).toBeVisible();
    expect(allowed()).toHaveLength(4);
    await pick("Farah");
    expect(details().getByText("Invitation expired")).toBeVisible();
    expect(details().getByText("Expired")).toBeVisible();
  });

  it("can be cancelled", async () => {
    await open(TEAM);
    await pick("Nadia");
    setTeam([aisha, arif]);
    fireEvent.click(button("Cancel invitation"));
    expect(await screen.findByText("Invitation cancelled")).toBeInTheDocument();
    expect(fake.cancelInvite).toHaveBeenCalledWith({ data: { id: idOf("Nadia") } });
    await waitFor(() => expect(rows()).toHaveLength(2));
  });

  it("can be sent again after it ran out", async () => {
    await open(TEAM);
    await pick("Farah");
    fireEvent.click(button("Invite again"));
    await settle();
    expect(fake.inviteStaff).toHaveBeenCalledWith({
      data: {
        name: "Farah",
        email: "farah@example.test",
        role: "kitchen",
        branchId: klcc.id,
        again: true,
      },
    });
  });

  it("to be a manager is only for an admin to change", async () => {
    setTeam([aisha, arif], [invite("Nadia", { role: "manager" })]);
    await open(TEAM);
    await pick("Nadia");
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
    tap("Invite staff");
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

  it("says when they can start right away", async () => {
    fake.inviteStaff.mockResolvedValue("granted");
    await start();
    fillIn();
    await send();
    expect(await screen.findByText("Done. They can start right away.")).toBeInTheDocument();
  });
});
