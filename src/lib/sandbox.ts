import { randomInt, randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { ApiError, coordinate, sandboxDb } from "./db";
import { retryLead, submitLead } from "./allocation";
import { sendNotification, type NotificationAdapter } from "./notifications";
import { paymentWebhook, signPayment, subscribe } from "./payments";
import { leadInput } from "./validation";

export const simulation: NotificationAdapter = async () => ({
  status: "SIMULATED", detail: "Test notification simulated. No email sent.",
});

export async function generateLeads(client: PrismaClient, count: number, serviceId: string, failDelivery: boolean) {
  const names = ["Aarav Mehta", "Diya Rao", "Ishaan Patel", "Ananya Shah", "Mira Reddy", "Aditya Nair", "Tara Menon", "Rohan Das"];
  const cities = ["Hyderabad", "Pune", "Bengaluru", "Mumbai"];
  const areaCodes = ["202", "212", "213", "312", "415", "512", "617", "702", "718", "917"];
  const used = await client.lead.findMany({ where: { serviceId }, select: { mobile: true } });
  const booked = new Set(used.map(({ mobile }) => mobile));
  const available = areaCodes.flatMap((area) => Array.from({ length: 100 }, (_, number) =>
    `+1${area}55501${String(number).padStart(2, "0")}`,
  )).filter((mobile) => !booked.has(mobile));
  if (available.length < count) throw new ApiError(409, "TEST_NUMBERS_USED", "Clear the sandbox to reuse its fictional mobile numbers.");
  const phones = Array.from({ length: count }, () => available.splice(randomInt(available.length), 1)[0]);
  const rows = await Promise.allSettled(phones.map((mobile, index) => submitLead(client, leadInput.parse({
    name: names[index % names.length], city: cities[index % cities.length], serviceId,
    mobile,
    description: "I would like a quote and the earliest available appointment this week.",
  }))));
  const stats = { submitted: 0, allocated: 0, pending: 0, duplicates: 0, failures: 0 };
  for (const result of rows) {
    if (result.status === "rejected") {
      if (result.reason instanceof ApiError && result.reason.code === "DUPLICATE_LEAD") stats.duplicates++;
      else stats.failures++;
      continue;
    }
    stats.submitted++;
    if (result.value.status === "ALLOCATED") stats.allocated++;
    else stats.pending++;
    const adapter = failDelivery ? async () => { throw new Error("Simulated delivery failure."); } : simulation;
    await Promise.allSettled(result.value.notifications.map((id) => sendNotification(client, id, adapter)));
  }
  return stats;
}

export async function simulatePayment(client: PrismaClient, providerId: string, scenario: string) {
  const type = scenario === "failure" ? "payment.failed" : "payment.succeeded";
  // Validate configuration before creating a record for a simulation.
  signPayment(Buffer.alloc(0));
  const { paymentId } = await subscribe(client, providerId);
  const raw = Buffer.from(JSON.stringify({ id: randomUUID(), paymentId, type }));
  const signature = signPayment(raw);
  if (scenario === "invalid") {
    try {
      await paymentWebhook(client, raw, `sha256=${"0".repeat(64)}`, type);
    } catch (error) {
      if (error instanceof ApiError && error.code === "INVALID_SIGNATURE") return { paymentId, rejected: true };
      throw error;
    }
    throw new Error("The invalid signature was unexpectedly accepted.");
  }
  const first = await paymentWebhook(client, raw, signature, type);
  const replay = scenario === "duplicate" ? await paymentWebhook(client, raw, signature, type) : null;
  return { paymentId, first, replay };
}

export async function recoverSandbox(client: PrismaClient, operation: "allocation" | "notification", id: string) {
  if (operation === "notification") return sendNotification(client, id, simulation);
  const { notifications, ...lead } = await retryLead(client, id);
  await Promise.allSettled(notifications.map((notificationId) => sendNotification(client, notificationId, simulation)));
  return lead;
}

export async function clearSandbox() {
  return coordinate(sandboxDb(), async (tx) => {
    await tx.lead.deleteMany();
    await tx.subscription.deleteMany();
    await tx.providerMonth.deleteMany();
    await tx.service.updateMany({ data: { cursor: 0 } });
    return { cleared: true };
  });
}
