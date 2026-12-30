import { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";

import { ListEmpty, ListFailed } from "@/components/list-state";
import { RequestError } from "@/lib/request";
import { useLang } from "@/providers/lang-provider";

import { problemCodes } from "./queries";

interface TaxpayerFailedProps {
  error: Error;
  onRetry: () => void;
}

/** What appears in the place of the data: the explanation of the problem, or a way to try again. */
export function TaxpayerFailed({ error, onRetry }: TaxpayerFailedProps) {
  const texts = taxpayerTexts[useLang()];
  const code =
    error instanceof RequestError && problemCodes.find((problem) => problem === error.code);
  return code ? <ListEmpty {...texts.problems[code]} /> : <ListFailed onRetry={onRetry} />;
}
