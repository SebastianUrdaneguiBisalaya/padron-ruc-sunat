/** The largest body that a request needs is a lookup of 100 RUCs, of about 2 KB. */
const MAX_BYTES = 16 * 1024;

/** Whether a body is too large, or does not say its size. It is checked before reading it. */
export function isTooLarge({ headers }: Request): boolean {
  return headers.has("transfer-encoding") || Number(headers.get("content-length") ?? 0) > MAX_BYTES;
}
