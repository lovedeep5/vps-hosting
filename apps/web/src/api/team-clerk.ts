// Teams are Clerk Organizations. Roles map org:admin -> admin, everything else -> member.
import type { Team, TeamRole, TeamSummary } from "@vps/types";
import { clerkReady } from "./clerk";
import { ApiError } from "./client";

const role = (r: string): TeamRole => (r === "org:admin" ? "admin" : "member");
const orgRole = (r: TeamRole) => `org:${r}`;

/** Clerk resource methods throw ClerkAPIResponseError; give the screen the readable part. */
async function tryClerk<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    const err = e as { errors?: { longMessage?: string; message?: string }[]; message?: string };
    throw new ApiError(err.errors?.[0]?.longMessage ?? err.errors?.[0]?.message ?? err.message ?? "Something went wrong.");
  }
}

async function activeOrg() {
  const { clerk } = await clerkReady();
  if (!clerk.organization) throw new ApiError("Pick or create a team first.", 404);
  return { clerk, org: clerk.organization };
}

export const clerkTeam = {
  async list(): Promise<TeamSummary[]> {
    const { clerk } = await clerkReady();
    if (!clerk.user) return [];
    const res = await clerk.user.getOrganizationMemberships({ pageSize: 50 });
    return res.data.map((m) => ({ id: m.organization.id, name: m.organization.name, role: role(m.role), active: m.organization.id === clerk.organization?.id }));
  },

  async current(): Promise<Team> {
    const { clerk, org } = await activeOrg();
    const [members, invites] = await Promise.all([org.getMemberships({ pageSize: 100 }), org.getInvitations({ status: ["pending"], pageSize: 100 })]);
    const me = members.data.find((m) => m.publicUserData?.userId === clerk.user?.id);
    return {
      id: org.id,
      name: org.name,
      yourRole: role(me?.role ?? "org:member"),
      memberLimit: org.maxAllowedMemberships > 0 ? org.maxAllowedMemberships : null,
      members: members.data.map((m) => {
        const p = m.publicUserData;
        const name = [p?.firstName, p?.lastName].filter(Boolean).join(" ");
        return {
          userId: p?.userId ?? m.id,
          name: name || p?.identifier || "Member",
          email: p?.identifier ?? "",
          role: role(m.role),
          joinedAt: m.createdAt.toISOString(),
          you: p?.userId === clerk.user?.id,
        };
      }),
      invites: invites.data.map((i) => ({ id: i.id, email: i.emailAddress, role: role(i.role), sentAt: i.createdAt.toISOString() })),
    };
  },

  async create(name: string): Promise<void> {
    const { clerk } = await clerkReady();
    await tryClerk(async () => {
      const org = await clerk.createOrganization({ name: name.trim() });
      await clerk.setActive({ organization: org.id });
    });
  },

  async switchTo(id: string): Promise<void> {
    const { clerk } = await clerkReady();
    await tryClerk(() => clerk.setActive({ organization: id }));
  },

  async rename(name: string): Promise<Team> {
    const { org } = await activeOrg();
    await tryClerk(() => org.update({ name: name.trim() }));
    return clerkTeam.current();
  },

  async invite(email: string, r: TeamRole): Promise<Team> {
    const { org } = await activeOrg();
    await tryClerk(() => org.inviteMember({ emailAddress: email.trim(), role: orgRole(r) }));
    return clerkTeam.current();
  },

  async revokeInvite(id: string): Promise<Team> {
    const { org } = await activeOrg();
    const res = await org.getInvitations({ status: ["pending"], pageSize: 100 });
    await tryClerk(async () => void (await res.data.find((i) => i.id === id)?.revoke()));
    return clerkTeam.current();
  },

  async setRole(userId: string, r: TeamRole): Promise<Team> {
    const { org } = await activeOrg();
    await tryClerk(() => org.updateMember({ userId, role: orgRole(r) }));
    return clerkTeam.current();
  },

  async remove(userId: string): Promise<Team> {
    const { org } = await activeOrg();
    await tryClerk(() => org.removeMember(userId));
    return clerkTeam.current();
  },

  /** Leaves the active team and switches to another one, if any. */
  async leave(): Promise<void> {
    const { clerk, org } = await activeOrg();
    const mine = await clerk.user!.getOrganizationMemberships({ pageSize: 50 });
    await tryClerk(async () => {
      await mine.data.find((m) => m.organization.id === org.id)?.destroy();
      const next = mine.data.find((m) => m.organization.id !== org.id);
      await clerk.setActive({ organization: next?.organization.id ?? null });
    });
  },
};
