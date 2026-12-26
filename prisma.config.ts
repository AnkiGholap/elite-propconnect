import { defineConfig } from "prisma/config";

try {
  process.loadEnvFile(".env");
} catch {
  // env provided by the host (CI/Vercel)
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx --env-file=.env prisma/seed.ts" },
  datasource: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "" },
});
