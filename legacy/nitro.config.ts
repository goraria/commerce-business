import { defineConfig } from "nitro";
import { port } from "./utils/environment.ts";

export default defineConfig({
  serverDir: ".",
  buildDir: ".nitro",
  alias: { "@": import.meta.dirname },
  handlers: [
    { route: "/**", middleware: true, handler: "./middlewares/http.ts" },
  ],
  errorHandler: "./app/error.ts",
  devServer: { port: Number(port) || 5059, hostname: "0.0.0.0" },
  vercel: { entryFormat: "web", functions: { runtime: "nodejs24.x" } },
});
