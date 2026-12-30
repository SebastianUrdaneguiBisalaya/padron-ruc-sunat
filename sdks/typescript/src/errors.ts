import { z } from "zod";

/** The API answered with an unexpected status, or with a body that is not valid. */
export class APIError extends Error {
  override name = "APIError";
  constructor(
    /** HTTP status. A 2xx means that the body was not valid. */
    readonly status: number,
    /** Stable code of the API, or null if the answer had none. Branch on it. */
    readonly code: string | null = null,
    /** Explanation for people, which may change. */
    message = `Unexpected API response (HTTP ${status})`,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** The API key is missing, unknown, revoked or expired (HTTP 401). */
export class UnauthorizedError extends APIError {
  override name = "UnauthorizedError";
}

/** The API key does not have the scope that the operation needs (HTTP 403). */
export class ForbiddenError extends APIError {
  override name = "ForbiddenError";
}

/**
 * The RUC or the API key does not exist, or no sync has run yet (HTTP 404). Any other 404,
 * for example because of a wrong base URL, is a plain APIError.
 */
export class NotFoundError extends APIError {
  override name = "NotFoundError";
}

/** The RUC is not eleven digits. */
export class InvalidRUCError extends Error {
  override name = "InvalidRUCError";
  constructor(message = "RUC must contain exactly 11 digits.") {
    super(message);
  }
}

/** The API could not be reached or did not answer in time. See `cause`. */
export class NetworkError extends Error {
  override name = "NetworkError";
}

const missing = new Set(["ruc_not_found", "sync_not_found", "key_not_found"]);
const bodySchema = z.object({ code: z.string().min(1), message: z.string().min(1) });

/** Turns an unexpected answer into an error. A proxy may have sent it, not the API. */
export async function responseError(res: Response): Promise<APIError | InvalidRUCError> {
  const body = await res
    .json()
    .then((json: unknown) => bodySchema.safeParse(json).data)
    .catch(() => undefined);
  const code = body?.code ?? null;
  if (res.status === 400 && code === "invalid_ruc") return new InvalidRUCError(body?.message);
  let type = APIError;
  if (res.status === 401) type = UnauthorizedError;
  if (res.status === 403) type = ForbiddenError;
  if (res.status === 404 && code !== null && missing.has(code)) type = NotFoundError;
  return new type(res.status, code, body?.message);
}

/** Whether the same request may succeed later. */
export function isTemporary(error: unknown): boolean {
  return (
    error instanceof NetworkError ||
    (error instanceof APIError && (error.status === 429 || error.status >= 500))
  );
}
