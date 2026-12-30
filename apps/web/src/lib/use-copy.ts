import { useMutation } from "@tanstack/react-query";

/** Copies a text, and says so with a toast. */
export function useCopy(success: string) {
  const { mutate } = useMutation({
    mutationFn: (text: string) => navigator.clipboard.writeText(text),
    meta: { success },
    // The text may be a secret, so it does not stay in memory.
    gcTime: 0,
  });
  return mutate;
}
