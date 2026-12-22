import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { sandboxDb } from "@/lib/db";
import { endpoint, json, ok } from "@/lib/http";
import { dashboard, notificationIssues, pending } from "@/lib/queries";
import { clearSandbox, generateLeads, recoverSandbox, simulatePayment } from "@/lib/sandbox";
import { leadFilters } from "@/lib/validation";

export const maxDuration = 60;

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate"), count: z.union([z.literal(1), z.literal(10), z.literal(20)]),
    serviceId: z.enum(["s1", "s2", "s3"]), failDelivery: z.boolean().default(false) }),
  z.object({ action: z.literal("payment"), providerId: z.string().regex(/^P[1-8]$/),
    scenario: z.enum(["success", "failure", "invalid", "duplicate"]) }),
  z.object({ action: z.literal("retry"), operation: z.enum(["allocation", "notification"]), id: z.uuid() }),
  z.object({ action: z.literal("clear"), confirmation: z.literal("CLEAR SANDBOX") }),
]);

export function GET(request: Request) {
  return endpoint(async () => {
    requireAdmin(request);
    const client = sandboxDb();
    const { page } = leadFilters.parse(Object.fromEntries(new URL(request.url).searchParams));
    const [overview, pendingLeads, notifications, events] = await Promise.all([
      dashboard(client), pending(client, page), notificationIssues(client, page),
      client.paymentEvent.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 8, take: 8,
        include: { payment: { select: { providerId: true } } },
      }),
    ]);
    return ok({ overview, pending: pendingLeads, notifications, events, page });
  });
}

export function POST(request: Request) {
  return endpoint(async () => {
    requireAdmin(request);
    const input = actionSchema.parse(await json(request));
    const client = sandboxDb();
    switch (input.action) {
      case "generate":
        return ok(await generateLeads(client, input.count, input.serviceId, input.failDelivery), "Lead batch completed.");
      case "payment":
        return ok(await simulatePayment(client, input.providerId, input.scenario), "Payment scenario completed.");
      case "retry":
        return ok(await recoverSandbox(client, input.operation, input.id), "Retry completed.");
      case "clear":
        return ok(await clearSandbox(), "Sandbox data cleared.");
    }
  });
}
