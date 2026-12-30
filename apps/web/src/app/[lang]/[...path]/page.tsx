import { notFound } from "next/navigation";

export { generateMetadata } from "../not-found";

/** Every address without a page. Without it, Next.js would show its own message in English. */
export default function Page() {
  notFound();
}
