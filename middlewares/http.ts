import { createNitroMiddleware } from "@gorth-com/principle/configs/nitro";
import { toResponse, type H3Event } from "nitro/h3";
import errorHandler from "@/app/error";
import { rateLimitStore } from "@/models/rate-limit";

export default createNitroMiddleware<H3Event>({
  maxBodySize: 1024 * 1024,
  timeoutMs: false,
  secureHeaders: { "Cache-Control": "no-store" },
  rateLimit: {
    limit: 100,
    windowMs: 60_000,
    store: rateLimitStore,
    skip: (request) => {
      const { pathname } = new URL(request.url);
      return (request.method === "GET" || request.method === "HEAD") &&
        (pathname === "/" || pathname === "/health");
    },
    key: (request) =>
      request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown",
  },
  toResponse: (value, event) => toResponse(value, event, event.app?.config),
  onError: errorHandler,
  onSignal: (event, signal) => {
    event.context.httpSignal = signal;
  },
});
