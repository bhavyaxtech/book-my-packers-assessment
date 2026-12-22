import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { endpoint, ok } from "@/lib/http";
import { notificationIssues } from "@/lib/queries";
import { leadFilters } from "@/lib/validation";

export function GET(request: Request) {
  return endpoint(async () => {
    requireAdmin(request);
    const { page } = leadFilters.parse(Object.fromEntries(new URL(request.url).searchParams));
    return ok(await notificationIssues(db(), page));
  });
}
