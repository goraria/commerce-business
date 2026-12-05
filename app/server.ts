import { Hono } from "hono";
import { defineHandler } from "nitro";
import errorHandler from "@/app/error";
import { commerceRoutes } from "@/routes/commerce";
import { sharedRoutes } from "@/routes/shared";
import { platformApplicationRoute } from "@/routes/platform-application";

export const router = new Hono();
router.onError(errorHandler);
router.notFound((context) => context.json({ error: "not_found" }, 404));
router.route("/commerce", commerceRoutes);
router.route("/", sharedRoutes);
router.route("/internal/platform-application", platformApplicationRoute);

export default defineHandler((event) => router.fetch(event.req));
