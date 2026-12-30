import { getAuth } from "@/lib/auth";
import { isTooLarge } from "@/lib/body-limit";

async function handle(request: Request) {
  if (isTooLarge(request)) return new Response(null, { status: 413 });
  const { handler } = await getAuth();
  return handler(request);
}

export { handle as GET, handle as POST };
