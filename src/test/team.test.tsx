import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { fake, makeAccount, MEMBER, open, OTHER_MEMBER, settle, signedInAs, tap } from "./app";

const DAY = 86_400_000;
const board = (over: object = {}) => ({
  allowed: true,
  isAdmin: true,
  orders: [],
  team: [{ userId: MEMBER, email: "boss@example.test", role: "admin" }],
  invites: [
    { email: "new@example.test", role: "staff", expiresAt: Date.now() + 3 * DAY },
    { email: "late@example.test", role: "admin", expiresAt: Date.now() - DAY },
  ],
  ...over,
});
const invited = (email: string) => within(screen.getByText(email).closest("li")!);
const invite = (email: string) => {
  fireEvent.change(screen.getByLabelText("Add a team member by email"), {
    target: { value: email },
  });
  tap("Add");
};

beforeEach(() => {
  signedInAs(MEMBER, makeAccount({ roles: ["admin"] }));
  fake.board = board();
});

describe("the team panel", () => {
  it("shows who is invited and until when, and which invitations ran out", async () => {
    await open("/staff");
    expect(await screen.findAllByTestId("team-invite")).toHaveLength(2);
    expect(invited("new@example.test").getByText(/^Invited until 18 Jun/)).toBeVisible();
    expect(invited("late@example.test").getByText("Invitation expired")).toBeVisible();
  });

  it("cancels an invitation", async () => {
    fake.cancelInvite.mockResolvedValue({ ok: true });
    await open("/staff");
    await screen.findAllByTestId("team-invite");
    fake.board = board({ invites: [] });
    fireEvent.click(invited("new@example.test").getByRole("button", { name: "Cancel invitation" }));
    await waitFor(() => expect(screen.queryByTestId("team-invite")).toBeNull());
    expect(fake.cancelInvite).toHaveBeenCalledWith({
      data: { email: "new@example.test", role: "staff" },
    });
  });

  it("sends an expired invitation again", async () => {
    fake.addMember.mockResolvedValue("invited");
    await open("/staff");
    await screen.findAllByTestId("team-invite");
    fireEvent.click(invited("late@example.test").getByRole("button", { name: "Invite again" }));
    await waitFor(() =>
      expect(fake.addMember).toHaveBeenCalledWith({
        data: { email: "late@example.test", role: "admin" },
      }),
    );
  });

  it.each([
    ["granted", "Done. They have this role now."],
    ["already", "They already have this role."],
    [
      "invited",
      "Invitation saved. Please tell them: they get the role after signing in with this email.",
    ],
    ["forbidden", "Only an admin can do this."],
    ["failed", "That didn't work. Please try again."],
  ])("says what happened: %s", async (answer, words) => {
    fake.addMember.mockResolvedValue(answer);
    await open("/staff");
    await screen.findAllByTestId("team-invite");
    invite("someone@example.test");
    expect(await screen.findByText(words)).toBeVisible();
  });

  it("is not there for staff who are not admins", async () => {
    signedInAs(OTHER_MEMBER, makeAccount({ roles: ["staff"] }));
    fake.board = board({ isAdmin: false, team: [], invites: [] });
    await open("/staff");
    await settle();
    expect(screen.queryByLabelText("Add a team member by email")).toBeNull();
    expect(screen.queryByTestId("team-invite")).toBeNull();
  });
});
