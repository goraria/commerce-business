import { defineMiddleware, assertBodySize, H3Event } from "nitro/h3";
import errorHandler from "@/app/error";
export default defineMiddleware(async (event, next) => {
  const policy = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
  for (const [key, value] of Object.entries(policy))
    event.res.headers.set(key, value);
  try {
    if (event.req.body) {
      const bounded = new H3Event(event.req.clone());
      assertBodySize(bounded, 1024 * 1024);
      await bounded.req.arrayBuffer();
    }
    const response = await next();
    if (response instanceof Response) {
      response.headers.set("Cache-Control", "no-store");
      response.headers.set("X-Content-Type-Options", "nosniff");
      response.headers.set("Referrer-Policy", "no-referrer");
    }
    return response;
  } catch (error) {
    const response = errorHandler(error);
    for (const [key, value] of Object.entries(policy))
      response.headers.set(key, value);
    return response;
  }
});
