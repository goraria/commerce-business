import { Hono } from "hono";
import { defineHandler } from "nitro";
import errorHandler from "@/app/error";
import { commerceRoutes } from "@/routes/commerce";
import { sharedRoutes } from "@/routes/shared";

export const router = new Hono();
router.onError(errorHandler);
router.notFound((context) => context.json({ error: "not_found" }, 404));
router.route("/commerce", commerceRoutes);
router.route("/", sharedRoutes);

export default defineHandler((event) => router.fetch(event.req));
