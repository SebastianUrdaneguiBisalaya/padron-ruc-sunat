import { RequestError } from "@/lib/request";

import { BATCH_SIZE } from "./schemas";
import type { Result } from "./schemas";

/** Waits in a row for the limit of requests of the member, which recovers in less than a second. */
const MAX_WAITS = 10;

interface Options {
  send: (rucs: string[], signal: AbortSignal) => Promise<Result[]>;
  signal: AbortSignal;
  /** Milliseconds before asking again when there were too many requests. */
  wait?: number;
}

/** Looks up a list in several requests, one after another, and gives the results of each one. */
export async function* lookUp(rucs: string[], { send, signal, wait = 1000 }: Options) {
  let waits = 0;
  /* oxlint-disable no-await-in-loop -- one request at a time, to leave room for the others */
  for (let start = 0; start < rucs.length;) {
    signal.throwIfAborted();
    try {
      yield await send(rucs.slice(start, start + BATCH_SIZE), signal);
      start += BATCH_SIZE;
      waits = 0;
    } catch (error) {
      const limited = error instanceof RequestError && error.code === "rate_limited";
      if (!limited || ++waits > MAX_WAITS) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  /* oxlint-enable no-await-in-loop */
}
