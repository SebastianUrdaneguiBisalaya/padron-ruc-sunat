import type { Lang } from "@peru-ruc-lookup/i18n";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import type { Method } from "./config.ts";
import { includesRole, roles } from "./roles.ts";
import type { Role } from "./roles.ts";

const DAY = 24 * 60 * 60 * 1000;
export const INVITATION_DAYS = 7;

/** Why the team did not change, with its HTTP status. */
const problems = {
  not_found: 404,
  already_member: 409,
  yourself: 409,
  last_admin: 409,
  /** The address is in `WEB_ADMIN_EMAILS`, so it would enter again as an administrator. */
  configured_admin: 409,
  /** The API did not revoke the keys, so the change is not complete. */
  keys_not_revoked: 502,
  /** The invitation is valid, but its email was not sent. */
  email_not_sent: 502,
} as const;

export type TeamProblem = keyof typeof problems;

export class TeamError extends Error {
  readonly code: TeamProblem;
  readonly status: number;

  constructor(code: TeamProblem, options?: ErrorOptions) {
    super(`The team did not change: ${code}`, options);
    this.name = "TeamError";
    this.code = code;
    this.status = problems[code];
  }
}

/**
 * Recognises a TeamError by its content. Next.js may load this file several times, and then
 * `instanceof` fails with the errors of another copy.
 */
export function isTeamError(error: unknown): error is TeamError {
  return (
    error instanceof Error &&
    error.name === "TeamError" &&
    "code" in error &&
    typeof error.code === "string" &&
    Object.hasOwn(problems, error.code)
  );
}

export interface TeamMember {
  id: string;
  email: string;
  name: string;
  role: Role;
  method: Method;
  /** An administrator of the configuration, who cannot change here. */
  configured: boolean;
  /** Has no access because someone started to remove them, and their keys are still to revoke. */
  blocked: boolean;
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  /** Days left, or 0 if it has expired. */
  daysLeft: number;
}

export interface PageOf<T> {
  total: number;
  items: T[];
}

export interface PageOptions {
  limit: number;
  offset: number;
}

export interface TeamDependencies {
  adminEmails: string[];
  /** Revokes the keys of a member whose scope is not in the list. */
  revokeKeys: (memberId: string, allowed: Role[]) => Promise<void>;
  /** Missing when the deployment does not send emails. */
  sendInvitation?: ((email: string, lang: Lang) => Promise<void>) | undefined;
}

export type Team = ReturnType<typeof createTeam>;

const asRole = (value: unknown): Role => roles.find((role) => role === value) ?? "read";

/** The people of the platform and the invitations. The caller checks who asks for each change. */
export function createTeam(db: DatabaseSync, dependencies: TeamDependencies) {
  const { adminEmails, revokeKeys, sendInvitation } = dependencies;
  db.exec(`CREATE TABLE IF NOT EXISTS invitation (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  )`);

  function toMember(row: Record<string, unknown>): TeamMember {
    const email = String(row["email"]);
    return {
      id: String(row["id"]),
      email,
      name: String(row["name"]),
      role: asRole(row["role"]),
      method: row["method"] === "google" ? "google" : "email",
      configured: adminEmails.includes(email),
      blocked: Boolean(row["blocked"]),
    };
  }

  const total = (table: "user" | "invitation") =>
    Number(db.prepare(`SELECT count(*) AS total FROM "${table}"`).get()?.["total"]);

  /** The member to change, if this administrator can change it. */
  function findChangeable(actorId: string, id: string): TeamMember {
    const row = db.prepare('SELECT * FROM "user" WHERE id = ?').get(id);
    if (!row) throw new TeamError("not_found");
    if (id === actorId) throw new TeamError("yourself");
    const member = toMember(row);
    if (member.configured) throw new TeamError("configured_admin");
    return member;
  }

  /** Fails if nobody else could manage the team. */
  function keepAdmin(id: string) {
    const others = db
      .prepare(`SELECT 1 FROM "user" WHERE role = 'admin' AND blocked = 0 AND id <> ? LIMIT 1`)
      .get(id);
    if (!others) throw new TeamError("last_admin");
  }

  async function revoke(id: string, allowed: Role[]) {
    try {
      await revokeKeys(id, allowed);
    } catch (cause) {
      throw new TeamError("keys_not_revoked", { cause });
    }
  }

  // Changes to one member wait for each other, so that no key appears between two steps.
  const waiting = new Map<string, Promise<unknown>>();

  async function exclusive<T>(id: string, change: () => Promise<T>): Promise<T> {
    const previous = waiting.get(id) ?? Promise.resolve();
    const current = previous.then(change, change);
    waiting.set(id, current);
    try {
      return await current;
    } finally {
      if (waiting.get(id) === current) waiting.delete(id);
    }
  }

  return {
    exclusive,

    members({ limit, offset }: PageOptions): PageOf<TeamMember> {
      const rows = db.prepare('SELECT * FROM "user" ORDER BY email LIMIT ? OFFSET ?');
      return { total: total("user"), items: rows.all(limit, offset).map(toMember) };
    },

    invitations({ limit, offset }: PageOptions): PageOf<Invitation> {
      const rows = db.prepare("SELECT * FROM invitation ORDER BY email LIMIT ? OFFSET ?");
      const now = Date.now();
      return {
        total: total("invitation"),
        items: rows.all(limit, offset).map((row) => ({
          id: String(row["id"]),
          email: String(row["email"]),
          role: asRole(row["role"]),
          daysLeft: Math.max(0, Math.ceil((Number(row["expires_at"]) - now) / DAY)),
        })),
      };
    },

    /** Invites an address, or renews its invitation. */
    async invite(address: string, role: Role, lang: Lang): Promise<void> {
      const email = address.toLowerCase();
      const member = db.prepare('SELECT 1 FROM "user" WHERE email = ?').get(email);
      if (member || adminEmails.includes(email)) throw new TeamError("already_member");
      db.prepare(
        `INSERT INTO invitation (id, email, role, expires_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (email) DO UPDATE SET role = excluded.role, expires_at = excluded.expires_at`,
      ).run(randomUUID(), email, role, Date.now() + INVITATION_DAYS * DAY);
      try {
        await sendInvitation?.(email, lang);
      } catch (cause) {
        throw new TeamError("email_not_sent", { cause });
      }
    },

    cancelInvitation(id: string): void {
      const { changes } = db.prepare("DELETE FROM invitation WHERE id = ?").run(id);
      if (changes === 0) throw new TeamError("not_found");
    },

    /** Changes a role. The keys that a lower role does not allow are revoked before. */
    setRole(actorId: string, id: string, role: Role): Promise<void> {
      return exclusive(id, async () => {
        const member = findChangeable(actorId, id);
        if (role !== "admin") keepAdmin(id);
        if (!includesRole(role, member.role)) {
          await revoke(
            id,
            roles.filter((scope) => includesRole(role, scope)),
          );
          // Another administrator may have changed while the API answered.
          keepAdmin(id);
        }
        db.prepare('UPDATE "user" SET role = ? WHERE id = ?').run(role, id);
      });
    },

    /**
     * Removes a member. The access ends at once, even if the API does not answer. In that case the
     * member stays in the list, without access, until another try revokes the keys.
     */
    remove(actorId: string, id: string): Promise<void> {
      return exclusive(id, async () => {
        findChangeable(actorId, id);
        keepAdmin(id);
        db.prepare('UPDATE "user" SET blocked = 1 WHERE id = ?').run(id);
        db.prepare("DELETE FROM session WHERE userId = ?").run(id);
        await revoke(id, []);
        db.prepare("DELETE FROM account WHERE userId = ?").run(id);
        db.prepare('DELETE FROM "user" WHERE id = ?').run(id);
      });
    },

    /** The role of a valid invitation for an address. */
    invitedRole(email: string): Role | null {
      const row = db
        .prepare("SELECT role FROM invitation WHERE email = ? AND expires_at > ?")
        .get(email, Date.now());
      return row ? asRole(row["role"]) : null;
    },

    /** An invitation ends when its address enters. */
    useInvitation(email: string): void {
      db.prepare("DELETE FROM invitation WHERE email = ?").run(email);
    },
  };
}
