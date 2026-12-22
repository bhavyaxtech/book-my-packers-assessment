import { createHmac, timingSafeEqual } from "node:crypto";
import { ApiError } from "./db";

export const sessionCookie = "prowider_admin";
export const sessionSeconds = 8 * 60 * 60;

function secret() {
  const key = process.env.ADMIN_ACCESS_KEY;
  if (!key || key.length < 24) throw new ApiError(503, "ADMIN_DISABLED", "Set an admin access key of at least 24 characters.");
  return key;
}

function equal(value: string, expected: string) {
  const a = Buffer.from(value);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function sessionSignature(expiry: string) {
  return createHmac("sha256", secret()).update(`prowider-admin:${expiry}`).digest("hex");
}

export function createSession(key: string) {
  if (!equal(key, secret())) throw new ApiError(401, "UNAUTHORIZED", "The access key is incorrect.");
  const expiry = String(Math.floor(Date.now() / 1000) + sessionSeconds);
  return `${expiry}.${sessionSignature(expiry)}`;
}

export function hasSession(value?: string) {
  if (!value || (process.env.ADMIN_ACCESS_KEY?.length ?? 0) < 24) return false;
  const [expiry, signature, extra] = value.split(".");
  return !extra && /^\d{10}$/.test(expiry) && !!signature
    && Number(expiry) > Date.now() / 1000 && equal(signature, sessionSignature(expiry));
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const target = new URL(request.url);
  const host = request.headers.get("host") ?? target.host;
  const protocol = request.headers.get("x-forwarded-proto") === "https" ? "https:" : target.protocol;
  if (origin !== `${protocol}//${host}`) {
    throw new ApiError(403, "ORIGIN", "This operation requires a same-origin request.");
  }
}

export function requireAdmin(request: Request) {
  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ") && equal(authorization.slice(7), secret())) return;
  const cookie = request.headers.get("cookie")?.match(/(?:^|;\s*)prowider_admin=([^;]+)/)?.[1];
  if (!hasSession(cookie)) throw new ApiError(401, "UNAUTHORIZED", "Admin access is required.");
  if (request.method !== "GET") sameOrigin(request);
}
