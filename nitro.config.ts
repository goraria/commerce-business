import { defineConfig } from "nitro";
import { port } from "./utils/environment.ts";

export default defineConfig({
  // Preserve standard Response cloning/status through middleware and compression.
  // Nitro's current srvx FastResponse loses status when a Response is used as init.
  features: { fastResponse: false },
  // Select native Vercel Queue delivery in both dev and production.
  preset: "vercel",
  serverDir: "./app",
  scanDirs: ["."],
  ignore: ["routes/**", "legacy/**"],
  buildDir: ".nitro",
  alias: { "@": import.meta.dirname },
  handlers: [
    { route: "/**", middleware: true, handler: "./middlewares/background.ts" },
    { route: "/**", middleware: true, handler: "./middlewares/http.ts" },
  ],
  errorHandler: "./app/error.ts",
  devServer: { port: Number(port) || 5059, hostname: "0.0.0.0" },
  experimental: { tasks: true },
  // Vercel Hobby supports daily cron schedules.
  scheduledTasks: { "0 0 * * *": "background:maintenance" },
  vercel: {
    entryFormat: "web",
    functions: { runtime: "nodejs24.x", maxDuration: 300 },
    queues: { triggers: [{ topic: "commerce-jobs", retryAfterSeconds: 60 }] },
  },
});
