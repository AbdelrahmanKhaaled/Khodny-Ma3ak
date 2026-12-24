// Prisma 7 configuration. The connection URL lives here (not in schema.prisma).
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'node prisma/seed.js' },
  datasource: {
    url: process.env.DATABASE_URL ?? 'mysql://placeholder:placeholder@localhost:3306/placeholder',
    // Required by `prisma migrate dev`. Must be a separate, disposable database (khodny_maak_shadow).
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
