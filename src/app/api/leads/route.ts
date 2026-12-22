import { after } from "next/server";
import { submitLead } from "@/lib/allocation";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { endpoint, json, ok } from "@/lib/http";
import { dispatch } from "@/lib/notifications";
import { assignments } from "@/lib/queries";
import { leadFilters, leadInput } from "@/lib/validation";

export const maxDuration = 30;

export function POST(request: Request) {
  return endpoint(async () => {
    const { notifications, ...lead } = await submitLead(db(), leadInput.parse(await json(request)));
    if (notifications.length) after(() => dispatch(db(), notifications));
    return ok(lead, "Request received.", 201);
  });
}

export function GET(request: Request) {
  return endpoint(async () => {
    requireAdmin(request);
    return ok(await assignments(db(), leadFilters.parse(Object.fromEntries(new URL(request.url).searchParams))));
  });
}
