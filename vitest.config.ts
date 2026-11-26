import { defineConfig } from "vitest/config";
import { tmpdir } from "node:os";
import { join } from "node:path";
export default defineConfig({
  envDir: false,
  cacheDir: join(tmpdir(), "gorth-commerce-vitest", "unit-vite"),
  resolve: { alias: { "@": import.meta.dirname } },
  test: {
    cache: false,
    fsModuleCachePath: join(tmpdir(), "gorth-commerce-vitest", "unit-fs"),
    include: ["tests/*.unit.test.ts"],
    restoreMocks: true,
    fileParallelism: false,
  },
});
