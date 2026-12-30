import { getApi } from "@/lib/api";
import { getAuth } from "@/lib/auth";

// With a wrong configuration the platform does not start.
try {
  getApi();
  await getAuth();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
