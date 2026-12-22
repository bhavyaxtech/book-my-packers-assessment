import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { endpoint, json, ok } from "@/lib/http";
import { subscribe } from "@/lib/payments";
import { providerInput } from "@/lib/validation";

export function POST(request: Request) {
  return endpoint(async () => {
    requireAdmin(request);
    const input = providerInput.parse(await json(request));
    return ok(await subscribe(db(), input.providerId), "Payment pending.", 201);
  });
}
