import { isTeamError } from "@peru-ruc-lookup/auth";
import type { Member } from "@peru-ruc-lookup/auth";
import { can } from "@peru-ruc-lookup/auth/roles";
import type { Permission } from "@peru-ruc-lookup/auth/roles";
import { z } from "zod";

import { apiFailure } from "./api";
import { getAuth } from "./auth";
import { isTooLarge } from "./body-limit";
import { createRateLimit } from "./rate-limit";

import "server-only";

interface Context<Params> {
  params: Promise<Params>;
}

interface Call<Params> {
  member: Member;
  request: Request;
  params: Params;
}

const pageSchema = z.object({ page: z.coerce.number().int().min(1).max(1_000_000).catch(1) });

// Next.js may load this file once for each route, and a member has one limit for all of them.
const store: { limit?: ReturnType<typeof createRateLimit> } = ((
  globalThis as { platformRoutes?: object }
).platformRoutes ??= {});

const failure = (status: number, code: string) => answer({ code }, status);

export class RouteError extends Error {
  constructor(readonly code: "forbidden" | "not_found") {
    super(code);
  }
}

function answer(body: unknown, status = 200) {
  if (body instanceof Response) return body;
  const headers = { "Cache-Control": "no-store" };
  return body === undefined
    ? new Response(null, { status: 204, headers })
    : Response.json(body, { status, headers });
}

/**
 * An internal route. It checks the session, the permission, the limit of the member and where the
 * request comes from, and turns the result and the errors into an answer.
 */
export function route<Params = unknown>(
  permission: Permission,
  handle: (call: Call<Params>) => unknown,
) {
  return async (request: Request, { params }: Context<Params>): Promise<Response> => {
    const auth = await getAuth();
    // Browsers always send the origin in the requests that change data.
    if (request.method !== "GET" && request.headers.get("origin") !== auth.origin) {
      return failure(403, "foreign_origin");
    }
    if (isTooLarge(request)) return failure(413, "invalid_request");
    const member = await auth.member(request.headers);
    if (!member) return failure(401, "unauthorized");
    if (!can(member.role, permission)) return failure(403, "forbidden");
    const wait = (store.limit ??= createRateLimit(60, 2))(member.id);
    if (wait > 0) {
      const response = failure(429, "rate_limited");
      response.headers.set("Retry-After", String(wait));
      return response;
    }
    try {
      return answer(await handle({ member, request, params: await params }));
    } catch (error) {
      // The person has already moved on, for example to another search.
      if (request.signal.aborted) return failure(499, "unknown");
      if (error instanceof RouteError) {
        return failure(error.code === "forbidden" ? 403 : 404, error.code);
      }
      if (isTeamError(error)) {
        if (error.cause) console.error(error.message, error.cause);
        return failure(error.status, error.code);
      }
      if (error instanceof z.ZodError || error instanceof SyntaxError) {
        return failure(400, "invalid_request");
      }
      const known = apiFailure(error);
      if (known) return failure(known.status, known.code);
      console.error("An internal route failed:", error);
      return failure(500, "unknown");
    }
  };
}

/** The part of a list that `?page=` asks for. */
export function pageOf(request: Request, limit: number) {
  const { page } = pageSchema.parse({ page: new URL(request.url).searchParams.get("page") ?? 1 });
  return { limit, offset: (page - 1) * limit };
}
