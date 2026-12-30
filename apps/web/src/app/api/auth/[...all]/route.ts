import { getAuth } from "@/lib/auth";

async function handle(request: Request) {
  const { handler } = await getAuth();
  return handler(request);
}

export { handle as GET, handle as POST };
