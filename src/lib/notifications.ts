import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { Resend } from "resend";
import { ApiError } from "./db";

export const recoverableNotifications = (now = new Date()) => ({
  OR: [
    { status: "QUEUED" as const },
    { status: "FAILED" as const },
    { status: "SENDING" as const, leaseUntil: { lte: now } },
  ],
});

type Delivery = { status: "SENT" | "SIMULATED"; detail: string };
type Message = { id: string; to: string | null; provider: string; leadId: string; service: string };
export type NotificationAdapter = (message: Message) => Promise<Delivery>;

const deliver: NotificationAdapter = async (message) => {
  const mode = process.env.NOTIFICATION_MODE ?? "simulate";
  if (mode === "simulate") return { status: "SIMULATED", detail: "Development simulation. No email sent." };
  if (mode !== "email") throw new Error("Invalid notification mode.");
  const { RESEND_API_KEY, NOTIFICATION_FROM } = process.env;
  if (!RESEND_API_KEY || !NOTIFICATION_FROM) throw new Error("Email delivery configuration is incomplete.");
  if (!message.to) throw new Error("Provider email address is missing.");
  const { data, error } = await new Resend(RESEND_API_KEY).emails.send({
    from: NOTIFICATION_FROM,
    to: message.to,
    subject: `New ${message.service} lead`,
    text: `${message.provider} has a new assignment. Sign in to the Prowider dashboard and find lead ${message.leadId}.`,
  }, { idempotencyKey: `prowider-lead/${message.id}` });
  if (error) throw new Error(`Email provider returned ${error.name}.`);
  return { status: "SENT", detail: `Email accepted (${data?.id}).` };
};

export async function sendNotification(client: PrismaClient, id: string, adapter: NotificationAdapter = deliver) {
  const token = randomUUID();
  const claimed = await client.$transaction(async (tx) => {
    const now = new Date();
    const result = await tx.notificationLog.updateMany({
      where: { id, ...recoverableNotifications(now) },
      data: { status: "SENDING", leaseToken: token, leaseUntil: new Date(now.getTime() + 120000), attemptCount: { increment: 1 } },
    });
    if (!result.count) return false;
    await tx.notificationAttempt.updateMany({
      where: { notificationId: id, status: "SENDING" },
      data: { status: "FAILED", detail: "Previous delivery attempt expired.", finishedAt: now },
    });
    await tx.notificationAttempt.create({ data: { id: token, notificationId: id, status: "SENDING" } });
    return true;
  });

  const log = await client.notificationLog.findUnique({
    where: { id }, include: { assignment: { include: { lead: { include: { service: true } } } } },
  });
  if (!log) throw new ApiError(404, "NOTIFICATION_NOT_FOUND", "Notification not found.");
  if (!claimed) return { status: log.status, skipped: true };

  let result: Delivery | { status: "FAILED"; detail: string };
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const provider = await client.provider.findUniqueOrThrow({ where: { id: log.assignment.providerId } });
    result = await Promise.race([
      adapter({ id, to: provider.email, provider: provider.name, leadId: log.assignment.leadId, service: log.assignment.lead.service.name }),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Delivery confirmation timed out.")), 8000);
      }),
    ]);
  } catch (error) {
    result = { status: "FAILED", detail: error instanceof Error ? error.message.slice(0, 250) : "Delivery failed." };
  } finally {
    clearTimeout(timeout);
  }

  await client.$transaction(async (tx) => {
    const updated = await tx.notificationLog.updateMany({
      where: { id, leaseToken: token },
      data: { status: result.status, leaseToken: null, leaseUntil: null },
    });
    if (updated.count) {
      await tx.notificationAttempt.update({
        where: { id: token }, data: { ...result, finishedAt: new Date() },
      });
    }
  });
  return { status: result.status, skipped: false };
}

export async function dispatch(client: PrismaClient, ids: string[]) {
  const results = await Promise.allSettled(ids.map((id) => sendNotification(client, id)));
  for (const result of results) {
    if (result.status === "rejected") console.error("Notification dispatch deferred", result.reason);
  }
}
