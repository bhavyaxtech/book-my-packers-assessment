import { createHmac, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";
import { ApiError, coordinate, databaseTime, monthOf } from "./db";
import { parseJson } from "./http";

export type PaymentType = "payment.succeeded" | "payment.failed";

const eventSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  paymentId: z.uuid(),
  type: z.enum(["payment.succeeded", "payment.failed"]),
}).strict();

function signature(raw: Buffer) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || secret.length < 32) {
    throw new ApiError(503, "WEBHOOK_DISABLED", "Set a webhook secret of at least 32 characters.");
  }
  return createHmac("sha256", secret).update(raw).digest();
}

export function signPayment(raw: Buffer) {
  return `sha256=${signature(raw).toString("hex")}`;
}

export async function subscribe(client: PrismaClient, providerId: string) {
  return coordinate(client, async (tx) => {
    if (!await tx.provider.findUnique({ where: { id: providerId } })) {
      throw new ApiError(404, "PROVIDER_NOT_FOUND", "Provider not found.");
    }
    const payment = await tx.subscription.create({ data: { providerId } });
    return { paymentId: payment.id, providerId, status: payment.status };
  });
}

export async function paymentWebhook(client: PrismaClient, raw: Buffer, header: string | null, type: PaymentType) {
  if (!header || !/^sha256=[0-9a-f]{64}$/.test(header)
    || !timingSafeEqual(Buffer.from(header.slice(7), "hex"), signature(raw))) {
    throw new ApiError(401, "INVALID_SIGNATURE", "The webhook signature is invalid.");
  }
  const event = eventSchema.parse(parseJson(raw));
  if (type !== event.type) throw new ApiError(400, "EVENT_TYPE_MISMATCH", "The event type does not match this endpoint.");

  return coordinate(client, async (tx) => {
    const previous = await tx.paymentEvent.findUnique({ where: { id: event.id } });
    if (previous) {
      if (previous.paymentId !== event.paymentId || previous.eventType !== type) {
        throw new ApiError(409, "EVENT_ID_CONFLICT", "The event ID belongs to a different payment event.");
      }
      return { duplicate: true, outcome: previous.outcome };
    }

    const payment = await tx.subscription.findUnique({ where: { id: event.paymentId } });
    if (!payment) throw new ApiError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
    let outcome = "ALREADY_FINALIZED";
    if (payment.status === "PENDING") {
      const now = await databaseTime(tx);
      const status = type === "payment.succeeded" ? "ACTIVE" : "FAILED";
      await tx.subscription.update({ where: { id: payment.id }, data: { status, processedAt: now } });
      outcome = status;
      if (status === "ACTIVE") {
        await tx.provider.update({ where: { id: payment.providerId }, data: { quota: 10 } });
        await tx.providerMonth.updateMany({
          where: { providerId: payment.providerId, month: monthOf(now) },
          data: { allowanceUsed: 0 },
        });
      }
    }
    await tx.paymentEvent.create({
      data: { id: event.id, paymentId: event.paymentId, eventType: type, outcome },
    });
    return { duplicate: false, outcome };
  });
}
