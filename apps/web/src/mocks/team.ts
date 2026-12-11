// Mock teams (Clerk Organizations when live). Only api/ may import this.
// "taken@example.com" is already a member, so inviting it fails.
import type { Team, TeamRole, TeamSummary } from "@vps/types";

const day = 86_400_000;
type Store = { teams: (Omit<Team, "yourRole"> & { yourRole: TeamRole })[]; active: string };
let store: Store | null = null;

function get(now: number): Store {
  store ??= {
    active: "org_main",
    teams: [
      {
        id: "org_main",
        name: "Lovedeep's team",
        yourRole: "admin",
        memberLimit: 5,
        members: [
          { userId: "user_me", name: "Lovedeep", email: "you@example.com", role: "admin", joinedAt: new Date(now - 160 * day).toISOString(), you: true },
          { userId: "user_priya", name: "Priya Shah", email: "priya@example.com", role: "member", joinedAt: new Date(now - 40 * day).toISOString(), you: false },
          { userId: "user_taken", name: "Sam Taken", email: "taken@example.com", role: "member", joinedAt: new Date(now - 12 * day).toISOString(), you: false },
        ],
        invites: [{ id: "inv_1", email: "ops@example.com", role: "member", sentAt: new Date(now - 2 * day).toISOString() }],
      },
      { id: "org_client", name: "Client sites", yourRole: "member", memberLimit: 5, members: [], invites: [] },
    ],
  };
  return store;
}

const active = (now: number) => {
  const s = get(now);
  return s.teams.find((t) => t.id === s.active)!;
};
const adminOnly = (t: Team) => {
  if (t.yourRole !== "admin") throw new Error("Only team admins can do that.");
};

export const list = (now: number): TeamSummary[] =>
  get(now).teams.map((t) => ({ id: t.id, name: t.name, role: t.yourRole, active: t.id === get(now).active }));
export const current = (now: number): Team => active(now);

export function create(now: number, name: string) {
  if (!name.trim()) throw new Error("Give the team a name.");
  const id = `org_${Math.random().toString(36).slice(2, 8)}`;
  get(now).teams.push({
    id,
    name: name.trim(),
    yourRole: "admin",
    memberLimit: 5,
    invites: [],
    members: [{ userId: "user_me", name: "Lovedeep", email: "you@example.com", role: "admin", joinedAt: new Date(now).toISOString(), you: true }],
  });
  get(now).active = id;
}

export function switchTo(now: number, id: string) {
  if (!get(now).teams.some((t) => t.id === id)) throw new Error("That team does not exist.");
  get(now).active = id;
}

export function rename(now: number, name: string): Team {
  const t = active(now);
  adminOnly(t);
  if (!name.trim()) throw new Error("Give the team a name.");
  t.name = name.trim();
  return t;
}

export function invite(now: number, email: string, role: TeamRole): Team {
  const t = active(now);
  adminOnly(t);
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error("Enter a valid email address.");
  if (t.members.some((m) => m.email === e)) throw new Error(`${e} is already in this team.`);
  if (t.invites.some((i) => i.email === e)) throw new Error(`${e} already has an invitation.`);
  if (t.memberLimit && t.members.length + t.invites.length >= t.memberLimit) throw new Error(`This team can have ${t.memberLimit} people, invitations included.`);
  t.invites.unshift({ id: `inv_${now}`, email: e, role, sentAt: new Date(now).toISOString() });
  return t;
}

export function revokeInvite(now: number, id: string): Team {
  const t = active(now);
  adminOnly(t);
  t.invites = t.invites.filter((i) => i.id !== id);
  return t;
}

export function setRole(now: number, userId: string, role: TeamRole): Team {
  const t = active(now);
  adminOnly(t);
  const m = t.members.find((x) => x.userId === userId);
  if (!m) throw new Error("That person is not in this team.");
  if (m.role === "admin" && role === "member" && t.members.filter((x) => x.role === "admin").length === 1) throw new Error("A team needs at least one admin.");
  m.role = role;
  if (m.you) t.yourRole = role;
  return t;
}

export function remove(now: number, userId: string): Team {
  const t = active(now);
  adminOnly(t);
  const m = t.members.find((x) => x.userId === userId);
  if (m?.you) throw new Error("Use Leave team to remove yourself.");
  t.members = t.members.filter((x) => x.userId !== userId);
  return t;
}

export function leave(now: number) {
  const s = get(now);
  const t = active(now);
  if (t.yourRole === "admin" && t.members.filter((x) => x.role === "admin").length === 1 && t.members.length > 1)
    throw new Error("Make someone else an admin before you leave.");
  s.teams = s.teams.filter((x) => x.id !== t.id);
  s.active = s.teams[0]?.id ?? "";
}
