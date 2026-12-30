import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ErrorText, errorKey } from "@/components/error-text";
import { RequestError } from "@/lib/request";

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: {
      /** Codes of the errors that the view explains by itself, so they need no message. */
      explained?: readonly string[];
    };
    mutationMeta: {
      /** What to say when the operation ends well. */
      success?: string;
    };
  }
}

/** The same error, repeated by several queries, shows one message. */
export function showError(error: Error) {
  toast.error(<ErrorText error={error} />, { id: errorKey(error) });
}

/** Tells the result of every operation, so that the views do not have to. */
export function createQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, { meta }) => {
        const explained = error instanceof RequestError && meta?.explained?.includes(error.code);
        if (!explained) showError(error);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        // The person cancelled it.
        if (error.name !== "AbortError") showError(error);
      },
      onSuccess: (_data, _variables, _result, mutation) => {
        if (mutation.meta?.success) toast.success(mutation.meta.success);
      },
    }),
    defaultOptions: { queries: { staleTime: 30_000, retry: false } },
  });
}
