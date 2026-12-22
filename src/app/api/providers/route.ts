import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { endpoint, ok } from "@/lib/http";
import { providers } from "@/lib/queries";

export function GET(request: Request) {
  return endpoint(async () => {
    requireAdmin(request);
    return ok(await providers(db()));
  });
}
