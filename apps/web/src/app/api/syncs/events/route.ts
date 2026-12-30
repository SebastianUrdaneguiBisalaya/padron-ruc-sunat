import { getApi } from "@/lib/api";
import { route } from "@/lib/route";
export const GET = route("platform:use", ({ request }) => {
  const stop = new AbortController();
  const events = getApi().watchSync(AbortSignal.any([request.signal, stop.signal]));
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const event = await events.next();
      if (event.done) controller.close();
      else controller.enqueue(encoder.encode("data: " + JSON.stringify(event.value) + "\n\n"));
    },
    async cancel() {
      stop.abort();
      await events.return();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
});
