import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ErrorText, errorKey } from "@/components/error-text";

declare module "@tanstack/react-query" {
  interface Register {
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
    queryCache: new QueryCache({ onError: showError }),
    mutationCache: new MutationCache({
      onError: showError,
      onSuccess: (_data, _variables, _result, mutation) => {
        if (mutation.meta?.success) toast.success(mutation.meta.success);
      },
    }),
    defaultOptions: { queries: { staleTime: 30_000, retry: false } },
  });
}
