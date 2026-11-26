import { defineConfig } from "drizzle-kit";
import { databaseUrl } from "./utils/environment.ts";
export default defineConfig({
  dialect: "postgresql",
  schema: "./database/schema.ts",
  out: "./database/generated",
  schemaFilter: ["commerce"],
  dbCredentials: { url: databaseUrl! },
});
