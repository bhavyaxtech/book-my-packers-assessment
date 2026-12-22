import { z } from "zod";
import { createSession, sameOrigin, sessionCookie, sessionSeconds } from "@/lib/auth";
import { endpoint, json, ok } from "@/lib/http";

export function POST(request: Request) {
  return endpoint(async () => {
    sameOrigin(request);
    const { key } = z.object({ key: z.string().min(1).max(512) }).parse(await json(request));
    const response = ok({}, "Signed in.");
    response.cookies.set(sessionCookie, createSession(key), {
      httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production",
      path: "/", maxAge: sessionSeconds,
    });
    return response;
  });
}

export function DELETE(request: Request) {
  return endpoint(async () => {
    sameOrigin(request);
    const response = ok({}, "Signed out.");
    response.cookies.delete(sessionCookie);
    return response;
  });
}
