import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { monthOf } from "./db";
import { recoverableNotifications } from "./notifications";
import type { Filters } from "./validation";

export async function providers(client: Pick<PrismaClient, "provider" | "providerMonth">) {
  const rows = await client.provider.findMany({
    orderBy: { id: "asc" },
    select: {
      id: true, name: true, active: true, quota: true,
      services: { select: { service: true }, orderBy: { serviceId: "asc" } },
      usage: { where: { month: monthOf(new Date()) } },
      payments: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        where: { status: "ACTIVE" }, take: 1, select: { status: true },
      },
      _count: { select: { payments: { where: { status: "PENDING" } } } },
    },
  });
  const totals = await client.providerMonth.groupBy({
    by: ["providerId"], _sum: { allocated: true },
  });
  const totalByProvider = new Map(totals.map(({ providerId, _sum }) => [providerId, _sum.allocated ?? 0]));
  return rows.map(({ usage, services, payments, _count, ...provider }) => {
    const allocated = usage[0]?.allocated ?? 0;
    const allowanceUsed = usage[0]?.allowanceUsed ?? 0;
    return {
      ...provider, allocated, allowance: Math.max(0, provider.quota - allowanceUsed),
      totalReceived: totalByProvider.get(provider.id) ?? 0,
      remaining: Math.max(0, provider.quota - allocated),
      services: services.map(({ service }) => ({ id: service.id, name: service.name })),
      subscription: payments.at(0)?.status ?? (_count.payments ? "PENDING" : "INACTIVE"),
    };
  });
}

export const pageSize = 8;

export async function assignments(client: PrismaClient, filters: Filters) {
  const mobile = filters.search.replace(/[^+\d]/g, "");
  const where: Prisma.LeadAssignmentWhereInput = {
    providerId: filters.provider || undefined,
    serviceId: filters.service || undefined,
    lead: filters.search ? {
      OR: [
        { name: { contains: filters.search.replace(/[%_\\]/g, "\\$&"), mode: "insensitive" } },
        ...(mobile ? [{ mobile: { contains: mobile } }] : []),
      ],
    } : undefined,
  };
  const [total, rows] = await client.$transaction([
    client.leadAssignment.count({ where }),
    client.leadAssignment.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * pageSize, take: pageSize,
      include: { lead: { include: { service: { select: { name: true } } } } },
    }),
  ], { isolationLevel: "RepeatableRead" });
  return { items: rows, total, page: filters.page, pageSize };
}

export async function pending(client: PrismaClient, page = 1) {
  const where = { status: "PENDING" as const };
  const [total, items] = await client.$transaction([
    client.lead.count({ where }),
    client.lead.findMany({
      where, include: { service: { select: { name: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip: (page - 1) * pageSize, take: pageSize,
    }),
  ], { isolationLevel: "RepeatableRead" });
  return { items, total, page, pageSize };
}

export async function notificationIssues(client: PrismaClient, page = 1) {
  const where = recoverableNotifications();
  const [total, items] = await client.$transaction([
    client.notificationLog.count({ where }),
    client.notificationLog.findMany({
      where, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize,
      include: {
        assignment: { select: { providerId: true, leadId: true } },
        attempts: { take: 1, orderBy: { createdAt: "desc" }, select: { detail: true } },
      },
    }),
  ], { isolationLevel: "RepeatableRead" });
  return { items, total, page, pageSize };
}

export async function dashboard(client: PrismaClient) {
  return client.$transaction(async (tx) => {
    const providerRows = await providers(tx);
    const services = await tx.service.findMany({ orderBy: { id: "asc" }, select: { id: true, name: true } });
    const leadCount = await tx.lead.count();
    const allocatedCount = await tx.lead.count({ where: { status: "ALLOCATED" } });
    const notificationCount = await tx.notificationLog.count({ where: recoverableNotifications() });
    const pendingCount = leadCount - allocatedCount;
    return { providers: providerRows, services, leadCount, allocatedCount, pendingCount, notificationCount };
  }, { isolationLevel: "RepeatableRead" });
}
