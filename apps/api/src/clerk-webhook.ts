import { verifyWebhook, type WebhookEvent } from "@clerk/backend/webhooks";
import type { FastifyInstance } from "fastify";
import { memberships, organizations, sqlTag, users, webhookEvents, type Db } from "@vps/db";

/** Deletes are final: give them a stamp no older event can beat. */
const FINAL = Number.MAX_SAFE_INTEGER;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const role = (r: string) => (r === "org:admin" ? "admin" : "member");

/**
 * Applies one Clerk event. Every upsert only wins when the event is newer than what is stored
 * (`clerk_updated_at`), so Clerk's unordered, retried deliveries end in the right state.
 */
async function apply(tx: Tx, evt: WebhookEvent) {
  switch (evt.type) {
    case "user.created":
    case "user.updated": {
      const u = evt.data;
      const email = u.email_addresses.find((e) => e.id === u.primary_email_address_id)?.email_address ?? u.email_addresses[0]?.email_address ?? null;
      const row = {
        id: u.id,
        email,
        name: [u.first_name, u.last_name].filter(Boolean).join(" ") || null,
        staff: (u.public_metadata as { staff?: unknown } | null)?.staff === true,
        createdAt: new Date(u.created_at),
        clerkUpdatedAt: u.updated_at,
      };
      await tx
        .insert(users)
        .values(row)
        .onConflictDoUpdate({
          target: users.id,
          set: { email: row.email, name: row.name, staff: row.staff, clerkUpdatedAt: row.clerkUpdatedAt },
          setWhere: sqlTag`${users.clerkUpdatedAt} <= ${row.clerkUpdatedAt}`,
        });
      return;
    }
    case "user.deleted": {
      if (!evt.data.id) return;
      await tx
        .insert(users)
        .values({ id: evt.data.id, clerkUpdatedAt: FINAL, deletedAt: new Date() })
        .onConflictDoUpdate({ target: users.id, set: { deletedAt: new Date(), clerkUpdatedAt: FINAL } });
      return;
    }
    case "organization.created":
    case "organization.updated": {
      const o = evt.data;
      await tx
        .insert(organizations)
        .values({ id: o.id, name: o.name, createdAt: new Date(o.created_at), clerkUpdatedAt: o.updated_at })
        .onConflictDoUpdate({
          target: organizations.id,
          set: { name: o.name, clerkUpdatedAt: o.updated_at },
          setWhere: sqlTag`${organizations.clerkUpdatedAt} <= ${o.updated_at}`,
        });
      return;
    }
    case "organization.deleted": {
      if (!evt.data.id) return;
      await tx
        .insert(organizations)
        .values({ id: evt.data.id, name: "(deleted)", clerkUpdatedAt: FINAL, deletedAt: new Date() })
        .onConflictDoUpdate({ target: organizations.id, set: { deletedAt: new Date(), clerkUpdatedAt: FINAL } });
      return;
    }
    case "organizationMembership.created":
    case "organizationMembership.updated": {
      const m = evt.data;
      await tx
        .insert(memberships)
        .values({ id: m.id, orgId: m.organization.id, userId: m.public_user_data.user_id, role: role(m.role), createdAt: new Date(m.created_at), clerkUpdatedAt: m.updated_at })
        .onConflictDoUpdate({
          target: memberships.id,
          set: { role: role(m.role), clerkUpdatedAt: m.updated_at },
          setWhere: sqlTag`${memberships.clerkUpdatedAt} <= ${m.updated_at}`,
        });
      return;
    }
    case "organizationMembership.deleted": {
      const m = evt.data;
      await tx
        .insert(memberships)
        .values({ id: m.id, orgId: m.organization.id, userId: m.public_user_data.user_id, role: role(m.role), clerkUpdatedAt: FINAL, deletedAt: new Date() })
        .onConflictDoUpdate({ target: memberships.id, set: { deletedAt: new Date(), clerkUpdatedAt: FINAL } });
      return;
    }
    default:
      return; // other event types are not mirrored
  }
}

/**
 * POST /webhooks/clerk. Verifies the Svix signature, ignores deliveries already seen (svix-id),
 * and applies the event in the same transaction as recording it, so a failure makes Clerk retry.
 */
export function clerkWebhook(app: FastifyInstance, db: Db, signingSecret: string | undefined) {
  app.register(async (scope) => {
    // signature covers the exact bytes, so keep the body as a string in this route only
    scope.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => done(null, body));
    scope.post("/webhooks/clerk", async (req, reply) => {
      if (!signingSecret) return reply.code(503).send({ error: "webhook not configured" });
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
      let evt: WebhookEvent;
      try {
        evt = await verifyWebhook(new Request("http://localhost/webhooks/clerk", { method: "POST", headers, body: req.body as string }), { signingSecret });
      } catch {
        return reply.code(400).send({ error: "invalid signature" });
      }
      const id = headers.get("svix-id")!;
      const fresh = await db.transaction(async (tx) => {
        const seen = await tx.insert(webhookEvents).values({ id, source: "clerk", type: evt.type }).onConflictDoNothing().returning({ id: webhookEvents.id });
        if (!seen.length) return false;
        await apply(tx, evt);
        return true;
      });
      req.log.info({ type: evt.type, id, duplicate: !fresh }, "clerk webhook");
      return { ok: true, duplicate: !fresh };
    });
  });
}
