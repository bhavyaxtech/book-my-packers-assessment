import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { endpoint, json, ok } from "@/lib/http";
import { sendNotification } from "@/lib/notifications";
import { idInput } from "@/lib/validation";

export const maxDuration = 30;

export function POST(request: Request) {
  return endpoint(async () => {
    requireAdmin(request);
    const { id } = idInput.parse(await json(request));
    const result = await sendNotification(db(), id);
    return ok(result, result.skipped ? "No retry was needed." : `Delivery status: ${result.status.toLowerCase()}.`);
  });
}
