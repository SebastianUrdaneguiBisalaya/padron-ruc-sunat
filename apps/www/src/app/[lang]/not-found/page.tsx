import { notFound } from "next/navigation";

export { generateMetadata } from "../not-found";

/** `next.config.ts` brings here every address that does not exist, in the language of its URL. */
export default function Page() {
  notFound();
}
