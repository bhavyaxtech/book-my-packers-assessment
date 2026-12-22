import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ApiError } from "./db";

export function ok<T>(data: T, message = "OK", status = 200) {
  return NextResponse.json({ success: true, message, data }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function endpoint(handler: () => Promise<Response>) {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof ApiError) return failure(error.status, error.code, error.message);
    if (error instanceof ZodError) {
      return failure(400, "VALIDATION_ERROR", "Check the highlighted fields.", error.flatten().fieldErrors);
    }
    console.error("Prowider request failed", error);
    return failure(500, "INTERNAL_ERROR", "The request could not be completed. Try again.");
  }
}

function failure(status: number, error: string, message: string, fields?: unknown) {
  return NextResponse.json({ success: false, message, error, fields }, {
    status, headers: { "Cache-Control": "no-store" },
  });
}

export async function rawBody(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new ApiError(415, "CONTENT_TYPE", "Send an application/json body.");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "INVALID_JSON", "A JSON body is required.");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const result = await reader.read();
    if (result.done) break;
    bytes += result.value.length;
    if (bytes > 16384) {
      await reader.cancel();
      throw new ApiError(413, "BODY_TOO_LARGE", "Request body exceeds 16 KiB.");
    }
    chunks.push(result.value);
  }
  return Buffer.concat(chunks);
}

export function parseJson(raw: Buffer) {
  try {
    return JSON.parse(raw.toString("utf8")) as unknown;
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Send valid JSON.");
  }
}

export async function json(request: Request) {
  return parseJson(await rawBody(request));
}
