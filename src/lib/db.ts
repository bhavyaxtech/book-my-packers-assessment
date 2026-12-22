import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { databaseClient } from "./prisma";

const clients = globalThis as typeof globalThis & {
  prowiderDb?: PrismaClient;
  prowiderSandbox?: PrismaClient;
};

export function db() {
  return clients.prowiderDb ??= databaseClient(process.env.DATABASE_URL);
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export function sandboxUrl(value = process.env.SANDBOX_DATABASE_URL) {
  if (!value) throw new ApiError(503, "SANDBOX_DISABLED", "Configure SANDBOX_DATABASE_URL to enable the test panel.");
  const url = new URL(value);
  if (url.searchParams.get("schema") !== "prowider_sandbox") {
    throw new ApiError(503, "SANDBOX_SCHEMA", "The test database must use schema=prowider_sandbox.");
  }
  return url.href;
}

export function sandboxDb() {
  const url = sandboxUrl();
  for (const primary of [process.env.DATABASE_URL, process.env.DIRECT_URL]) {
    if (primary && new URL(primary).searchParams.get("schema") === "prowider_sandbox") {
      throw new ApiError(503, "SANDBOX_SCHEMA", "The application database must use a separate schema.");
    }
  }
  return clients.prowiderSandbox ??= databaseClient(url);
}

export async function coordinate<T>(client: PrismaClient, operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await client.$transaction(async (tx) => {
        // Transaction-scoped, shared across app instances and connection pools.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(17932531, 1)`;
        return operation(tx);
      }, { maxWait: 12000, timeout: 12000, isolationLevel: "ReadCommitted" });
    } catch (error) {
      const transient = error instanceof Prisma.PrismaClientKnownRequestError
        && ["P2034", "P2024", "P2028"].includes(error.code);
      if (!transient || attempt >= 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 30 * (2 ** attempt) + Math.random() * 40));
    }
  }
}

export function monthOf(date: Date) {
  return date.getUTCFullYear() * 100 + date.getUTCMonth() + 1;
}

export async function databaseTime(tx: Prisma.TransactionClient) {
  const [result] = await tx.$queryRaw<[{ now: Date }]>`SELECT clock_timestamp() AS now`;
  return result.now;
}
