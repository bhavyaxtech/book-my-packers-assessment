import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ApiError, coordinate, databaseTime, monthOf } from "./db";
import type { LeadInput } from "./validation";

export async function submitLead(client: PrismaClient, input: LeadInput) {
  return coordinate(client, async (tx) => {
    if (!await tx.service.findUnique({ where: { id: input.serviceId }, select: { id: true } })) {
      throw new ApiError(404, "SERVICE_NOT_FOUND", "This service is unavailable.");
    }
    const id = randomUUID();
    const result = await tx.lead.createMany({ data: [{ id, ...input }], skipDuplicates: true });
    if (!result.count) {
      throw new ApiError(409, "DUPLICATE_LEAD", "A request already exists for this mobile number and service.");
    }
    return allocate(tx, id);
  });
}

export function retryLead(client: PrismaClient, id: string) {
  return coordinate(client, (tx) => allocate(tx, id));
}

async function allocate(tx: Prisma.TransactionClient, id: string) {
  const lead = await tx.lead.findUnique({ where: { id } });
  if (!lead) throw new ApiError(404, "LEAD_NOT_FOUND", "Lead not found.");
  if (lead.status === "ALLOCATED") {
    return { id, status: lead.status, reason: null, notifications: [] };
  }

  const now = await databaseTime(tx);
  const month = monthOf(now);
  const service = await tx.service.findUniqueOrThrow({
    where: { id: lead.serviceId },
    include: { providers: {
      orderBy: { providerId: "asc" },
      include: { provider: { include: { usage: { where: { month } } } } },
    } },
  });

  const mandatory = service.providers.filter((item) => item.mandatory);
  const optional = service.providers.filter((item) => !item.mandatory);
  const required = 3 - mandatory.length;
  const quotaAvailable = ({ provider }: typeof mandatory[number]) => {
    const usage = provider.usage[0];
    return (usage?.allocated ?? 0) < provider.quota && (usage?.allowanceUsed ?? 0) < provider.quota;
  };
  const unavailable = mandatory.flatMap((item) => {
    if (!item.provider.active) return [`${item.providerId} is inactive`];
    if (!quotaAvailable(item)) return [`${item.providerId} has exhausted its monthly quota`];
    return [];
  });
  const pending = async (reason: string) => {
    await tx.lead.update({ where: { id }, data: { reason } });
    return { id, status: "PENDING" as const, reason, notifications: [] };
  };
  if (mandatory.length !== (lead.serviceId === "s3" ? 2 : 1)) {
    return pending("The mandatory provider configuration is incomplete.");
  }
  if (unavailable.length) return pending(`Mandatory provider unavailable. ${unavailable.join(". ")}.`);

  const selected = mandatory.map((item) => item.providerId);
  let cursor = service.cursor;
  for (let scanned = 0; scanned < optional.length && selected.length < 3; scanned++) {
    const item = optional[cursor % optional.length];
    cursor = (cursor + 1) % optional.length;
    if (item.provider.active && quotaAvailable(item)) selected.push(item.providerId);
  }
  if (selected.length !== 3) {
    return pending(`Fewer than ${required} eligible additional providers have quota available.`);
  }

  const notifications: string[] = [];
  for (const providerId of selected) {
    await tx.providerMonth.upsert({
      where: { providerId_month: { providerId, month } },
      create: { providerId, month, allocated: 1, allowanceUsed: 1 },
      update: { allocated: { increment: 1 }, allowanceUsed: { increment: 1 } },
    });
    const assignment = await tx.leadAssignment.create({
      data: { leadId: lead.id, serviceId: lead.serviceId, providerId, month, createdAt: now, notification: { create: {} } },
      include: { notification: true },
    });
    notifications.push(assignment.notification!.id);
  }
  await tx.service.update({ where: { id: service.id }, data: { cursor } });
  await tx.lead.update({ where: { id }, data: { status: "ALLOCATED", reason: null, allocatedAt: now } });
  return { id, status: "ALLOCATED" as const, reason: null, notifications };
}
