import { SignInError, signInErrorCode } from "@peru-ruc-lookup/auth/client";
import { parseAsString, useQueryStates } from "nuqs";
import { useEffect } from "react";

import { showError } from "@/lib/query-client";

const parsers = { error: parseAsString, error_description: parseAsString };

/** Google returns its errors in the URL. Shows them like the others and cleans the URL. */
export function useGoogleError() {
  const [{ error }, setParams] = useQueryStates(parsers);
  useEffect(() => {
    if (!error) return;
    showError(new SignInError(signInErrorCode(error)));
    void setParams(null);
  }, [error, setParams]);
}
