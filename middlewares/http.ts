import { createNitroMiddleware } from "@gorth-com/principle/configs/nitro";
import { toResponse, type H3Event } from "nitro/h3";
import errorHandler from "@/app/error";

// Commerce retains no-store and does not acquire a new quota/CORS policy.
export default createNitroMiddleware<H3Event>({
  maxBodySize: 1024 * 1024,
  timeoutMs: false,
  secureHeaders: { "Cache-Control": "no-store" },
  toResponse: (value, event) => toResponse(value, event, event.app?.config),
  onError: errorHandler,
  onSignal: (event, signal) => {
    event.context.httpSignal = signal;
  },
});
