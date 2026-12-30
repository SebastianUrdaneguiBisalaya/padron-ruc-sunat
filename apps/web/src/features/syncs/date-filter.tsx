import { parseAsInteger, parseAsString, useQueryStates } from "nuqs";

const parsers = { page: parseAsInteger.withDefault(1), from: parseAsString, to: parseAsString };
export function useHistoryFilter() {
  const [{ page, from, to }, setView] = useQueryStates(parsers, { history: "push" });
  const current = Math.min(1000000, Math.max(1, page));
  return {
    page: current,
    query: new URLSearchParams({
      page: String(current),
      ...(from && { from }),
      ...(to && { to }),
    }).toString(),
    onPage: (next: number) => void setView({ page: next }),
    // Mount the shared calendar and popover here once they are available.
    control: null,
  };
}
