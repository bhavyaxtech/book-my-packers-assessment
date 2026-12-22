import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

export function databaseClient(value?: string, max = 5) {
  if (!value) throw new Error("DATABASE_URL is required.");
  const url = new URL(value);
  const schema = url.searchParams.get("schema") ?? "public";
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema)) throw new Error("Invalid PostgreSQL schema name.");
  const adapter = new PrismaPg({
    connectionString: value,
    max,
    connectionTimeoutMillis: 12000,
    idleTimeoutMillis: 10000,
  }, { schema });
  return new PrismaClient({ adapter });
}
