import { CommerceError } from "@/lib/errors";
import { z } from "@gorth-com/structure/cores/zod";
import { HTTPError } from "nitro/h3";
export default function errorHandler(error: unknown) {
  if (
    error instanceof HTTPError &&
    error.unhandled &&
    error.cause !== undefined
  )
    error = error.cause;
  if (error instanceof CommerceError)
    return Response.json({ error: error.code }, { status: error.status });
  if (error instanceof z.ZodError)
    return Response.json(
      { error: "validation_error", issues: error.issues },
      { status: 422 },
    );
  if (error instanceof HTTPError)
    return Response.json(
      {
        error:
          error.status === 404
            ? "not_found"
            : error.status === 413
              ? "payload_too_large"
              : "request_error",
      },
      { status: error.status, headers: error.headers },
    );
  const e = error as {
    code?: string;
    cause?: { code?: string };
    status?: number;
  };
  const code = e.cause?.code ?? e.code;
  if (code === "23505")
    return Response.json({ error: "conflict" }, { status: 409 });
  if (["23503", "23514", "22P02"].includes(code ?? ""))
    return Response.json(
      { error: "invalid_reference_or_value" },
      { status: 422 },
    );
  if (e.status === 413)
    return Response.json({ error: "payload_too_large" }, { status: 413 });
  return Response.json({ error: "internal_server_error" }, { status: 500 });
}
