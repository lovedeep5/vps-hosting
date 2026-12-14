// Who is calling: verifies the Clerk session token the web app sends as "Authorization: Bearer <token>",
// then works out the user and the active team. Every console route sits behind this.
import { verifyToken } from "@clerk/backend";
import type { FastifyReply, FastifyRequest } from "fastify";
import { organizations, users, type Db } from "@vps/db";
import type { TeamRole } from "@vps/types";

export interface Caller {
  userId: string;
  /** the active team (Clerk Organization) */
  orgId: string;
  role: TeamRole;
  staff: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    caller: Caller;
  }
}

export interface AuthOptions {
  /** PEM public key: verifies without a network call (tests, or CLERK_JWT_KEY in production) */
  jwtKey?: string;
  /** fetches Clerk's signing keys instead (CLERK_SECRET_KEY) */
  secretKey?: string;
  /** web origins allowed to have issued the token (the token's azp claim) */
  authorizedParties?: string[];
}

type Claims = {
  sub: string;
  sts?: string;
  /** v2 tokens */
  o?: { id?: string; rol?: string };
  /** v1 tokens */
  org_id?: string;
  org_role?: string;
  metadata?: { staff?: boolean };
};

const fail = (reply: FastifyReply, code: number, error: string) => reply.code(code).send({ error });

/** Turns the bearer token into `req.caller`, or answers 401 (no/bad token) or 403 (no team picked yet). */
export function authenticate(db: Db, opts: AuthOptions) {
  if (!opts.jwtKey && !opts.secretKey) throw new Error("API auth needs CLERK_JWT_KEY or CLERK_SECRET_KEY");
  const known = new Set<string>(); // ids already in our tables (saves a write per request)

  return async (req: FastifyRequest, reply: FastifyReply) => {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return fail(reply, 401, "Sign in first.");
    let claims: Claims;
    try {
      claims = (await verifyToken(token, {
        jwtKey: opts.jwtKey,
        secretKey: opts.secretKey,
        authorizedParties: opts.authorizedParties,
      })) as unknown as Claims;
    } catch {
      return fail(reply, 401, "Your session has expired. Sign in again.");
    }
    const orgId = claims.o?.id ?? claims.org_id;
    if (!orgId || claims.sts === "pending") return fail(reply, 403, "Pick a team first.");
    const rawRole = (claims.o?.rol ?? claims.org_role ?? "").replace(/^org:/, "");

    // The webhook normally creates these rows; if it has not arrived yet, add placeholders it will fill in.
    if (!known.has(claims.sub)) {
      await db.insert(users).values({ id: claims.sub }).onConflictDoNothing();
      known.add(claims.sub);
    }
    if (!known.has(orgId)) {
      await db.insert(organizations).values({ id: orgId, name: "" }).onConflictDoNothing();
      known.add(orgId);
    }

    req.caller = { userId: claims.sub, orgId, role: rawRole === "admin" ? "admin" : "member", staff: claims.metadata?.staff === true };
  };
}

/** preHandler for platform staff routes (/admin). Everyone else gets 403. */
export async function requireStaff(req: FastifyRequest, reply: FastifyReply) {
  if (!req.caller.staff) return fail(reply, 403, "This is for platform staff.");
}

/** preHandler for team-admin-only routes (billing, buying, deleting). Members get 403. */
export async function requireTeamAdmin(req: FastifyRequest, reply: FastifyReply) {
  if (req.caller.role !== "admin") return fail(reply, 403, "Only team admins can do this.");
}
