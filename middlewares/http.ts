import { createServiceHttp } from "@/modules/principle/http";
import errorHandler from "@/app/error";
import { rateLimitStore } from "@/models/rate-limit";

export default createServiceHttp(
  {
    maxBodySize: 1024 * 1024,
    timeoutMs: false,
    secureHeaders: { "Cache-Control": "no-store" },
    proxyPolicy: "vercel",
  },
  rateLimitStore,
  errorHandler,
);
