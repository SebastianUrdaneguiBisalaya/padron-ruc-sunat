import {
  type AuthInfo,
  bearerAuthChallengeResponse,
  OAuthError,
  OAuthErrorCode,
} from "@modelcontextprotocol/server";
import { type Client, UnauthorizedError } from "peru-ruc-lookup";

/** How long to wait for the API to check a key. */
const checkTimeoutMs = 2000;

/** Returns the key of a request with its client, or the 401 to answer. Keys are never stored. */
export async function authenticate(
  request: Request,
  clientId: string,
  createClient: (apiKey: string) => Client,
): Promise<AuthInfo | Response> {
  const [, token] = /^Bearer +(\S+)$/i.exec(request.headers.get("Authorization") ?? "") ?? [];
  if (!token) return unauthorized("Send an API key as a bearer token.");
  try {
    // The cheapest request that needs a key. Only its status matters.
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(checkTimeoutMs)]);
    await createClient(token).latestSync(signal);
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorized("The API key is not valid.");
    // No sync yet, or the API is failing. The tool explains it better than a status,
    // and it cannot return any data unless the API accepts the key.
  }
  return { token, clientId, scopes: [] };
}

function unauthorized(message: string): Response {
  return bearerAuthChallengeResponse(new OAuthError(OAuthErrorCode.InvalidToken, message));
}
