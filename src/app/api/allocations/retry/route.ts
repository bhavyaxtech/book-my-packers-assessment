import { after } from "next/server";
import { retryLead } from "@/lib/allocation";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { endpoint, json, ok } from "@/lib/http";
import { dispatch } from "@/lib/notifications";
import { idInput } from "@/lib/validation";

export const maxDuration = 30;

export function POST(request: Request) {
  return endpoint(async () => {
    requireAdmin(request);
    const { id } = idInput.parse(await json(request));
    const { notifications, ...lead } = await retryLead(db(), id);
    if (notifications.length) after(() => dispatch(db(), notifications));
    return ok(lead, lead.reason ?? "Lead allocated.");
  });
}
