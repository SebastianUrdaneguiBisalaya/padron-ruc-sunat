import { SignInError } from "@peru-ruc-lookup/auth/client";
import { beforeEach, expect, spyOn, test } from "bun:test";
import { toast } from "sonner";

import { createQueryClient } from "../src/lib/query-client.tsx";
import { RequestError } from "../src/lib/request.ts";

const success = spyOn(toast, "success").mockReturnValue("");
const failure = spyOn(toast, "error").mockReturnValue("");

beforeEach(() => {
  success.mockClear();
  failure.mockClear();
});

const queryFn = () => Promise.reject(new Error("a technical message"));

function run(mutationFn: () => Promise<unknown>, message?: string) {
  const client = createQueryClient();
  const options = { mutationFn, retry: false, ...(message && { meta: { success: message } }) };
  return client
    .getMutationCache()
    .build(client, options)
    .execute(undefined)
    .catch(() => {});
}

test("an operation that ends well shows the message that it declares, if any", async () => {
  await run(async () => 1, "Saved");
  await run(async () => 1);
  expect(success.mock.calls).toEqual([["Saved"]]);
  expect(failure).not.toHaveBeenCalled();
});

test("a failed operation shows its error and not its message", async () => {
  await run(() => Promise.reject(new SignInError("no_access")), "Saved");
  expect(success).not.toHaveBeenCalled();
  expect(failure.mock.lastCall?.[1]).toEqual({ id: "sign-in:no_access" });
});

test("a cancelled operation shows nothing", async () => {
  await run(() => Promise.reject(new DOMException("", "AbortError")), "Saved");
  expect(success).not.toHaveBeenCalled();
  expect(failure).not.toHaveBeenCalled();
});

test("the same error in several queries has one identifier, so it shows once", async () => {
  const client = createQueryClient();
  await Promise.allSettled(
    ["a", "b"].map((key) => client.fetchQuery({ queryKey: [key], queryFn })),
  );
  expect(failure.mock.calls.map(([, options]) => options)).toEqual([
    { id: "unknown" },
    { id: "unknown" },
  ]);
});

test("a problem that the view explains shows no message", async () => {
  const client = createQueryClient();
  const ask = (code: string) =>
    client
      .fetchQuery({
        queryKey: [code],
        queryFn: () => Promise.reject(new RequestError(code)),
        meta: { explained: ["no_data"] },
      })
      .catch(() => {});
  await ask("no_data");
  expect(failure).not.toHaveBeenCalled();
  await ask("offline");
  expect(failure.mock.lastCall?.[1]).toEqual({ id: "offline" });
});
