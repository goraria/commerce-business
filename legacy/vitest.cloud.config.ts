import { defineConfig } from "vitest/config";
import { tmpdir } from "node:os";
import { join } from "node:path";
export default defineConfig({
  envDir: false,
  cacheDir: join(tmpdir(), "gorth-commerce-vitest", "cloud-vite"),
  resolve: { alias: { "@": import.meta.dirname } },
  test: {
    cache: false,
    fsModuleCachePath: join(tmpdir(), "gorth-commerce-vitest", "cloud-fs"),
    include: ["tests/*.cloud.test.ts"],
    restoreMocks: true,
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 120000,
  },
});
