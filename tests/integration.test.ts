import "dotenv/config";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type { PrismaClient } from "../src/generated/prisma/client";
import { submitLead, retryLead } from "../src/lib/allocation";
import { databaseClient } from "../src/lib/prisma";
import { ApiError, monthOf } from "../src/lib/db";
import { sendNotification } from "../src/lib/notifications";
import { paymentWebhook, signPayment, subscribe } from "../src/lib/payments";
import { assignments, providers } from "../src/lib/queries";
import { leadFilters, leadInput } from "../src/lib/validation";

const source = process.env.TEST_DATABASE_URL;
if (!source) throw new Error("Set TEST_DATABASE_URL to a test PostgreSQL connection with schema creation privileges.");
const url = new URL(source);
const schema = `prowider_ci_${randomUUID().replaceAll("-", "")}`;
url.searchParams.set("schema", schema);
const client = databaseClient(url.href, 5);
const secondClient = databaseClient(url.href, 5);
const month = monthOf(new Date());
const env = { ...process.env, DATABASE_URL: url.href, DIRECT_URL: url.href };
let fixtureCreated = false;

function run(args: string[]) {
  const result = spawnSync(process.execPath, args, { env, encoding: "utf8", timeout: 60_000 });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return result.stdout;
}

before(() => {
  fixtureCreated = true;
  run([resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"]);
  run(["--import", "tsx", resolve("prisma/seed.ts")]);
  run(["--import", "tsx", resolve("prisma/seed.ts")]);
  process.env.WEBHOOK_SECRET = "integration-test-secret-not-for-production";
});

after(async () => {
  await secondClient.$disconnect();
  try {
    if (fixtureCreated) await client.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } finally {
    await client.$disconnect();
  }
});

beforeEach(async () => {
  await client.lead.deleteMany();
  await client.providerMonth.deleteMany();
  await client.subscription.deleteMany();
  await client.service.updateMany({ data: { cursor: 0 } });
  await client.provider.updateMany({ data: { active: true, quota: 10 } });
});

function input(index: number, serviceId = "s1") {
  return leadInput.parse({
    name: "Diya Rao", mobile: `+1202555${String(index).padStart(4, "0")}`, city: "Hyderabad",
    description: "I would like an appointment next week.", serviceId,
  });
}

async function assigned(id: string) {
  const rows = await client.leadAssignment.findMany({ where: { leadId: id }, orderBy: { providerId: "asc" } });
  return rows.map((row) => row.providerId);
}

function code(expected: string) {
  return (error: unknown) => error instanceof ApiError && error.code === expected;
}

function usage(providerId: string) {
  return client.providerMonth.findUniqueOrThrow({ where: { providerId_month: { providerId, month } } });
}

async function capped(providerId: string, count = 10) {
  await client.providerMonth.create({ data: { providerId, month, allocated: count, allowanceUsed: count } });
}

function paymentEvent(paymentId: string, type: "payment.succeeded" | "payment.failed" = "payment.succeeded", id = randomUUID()) {
  const raw = Buffer.from(JSON.stringify({ id, paymentId, type }));
  return { raw, send: (db: PrismaClient = client) => paymentWebhook(db, raw, signPayment(raw), type) };
}

test("seed reruns preserve exactly 3 services, 8 providers and 16 mappings", async () => {
  assert.equal(await client.service.count(), 3);
  assert.equal(await client.provider.count(), 8);
  assert.equal(await client.providerService.count(), 16);
});

test("lead submission persists customer details and three queued notifications", async () => {
  const result = await submitLead(client, input(100));
  const lead = await client.lead.findUniqueOrThrow({ where: { id: result.id } });
  assert.equal(lead.name, "Diya Rao");
  assert.equal(lead.status, "ALLOCATED");
  assert.equal(result.notifications.length, 3);
  assert.equal(await client.notificationLog.count({ where: { status: "QUEUED" } }), 3);
});

test("invalid mobile format fails validation and Indian numbers normalize", () => {
  assert.throws(() => leadInput.parse({ ...input(100), mobile: "1234" }));
  assert.equal(leadInput.parse({ ...input(100), mobile: "98765 43210" }).mobile, "+919876543210");
});

test("duplicate mobile and service are rejected while another service is accepted", async () => {
  await submitLead(client, input(100));
  await assert.rejects(submitLead(client, input(100)), code("DUPLICATE_LEAD"));
  await submitLead(client, input(100, "s2"));
  assert.equal(await client.lead.count(), 2);
});

for (const [serviceId, expected] of [
  ["s1", ["P1", "P2", "P3"]],
  ["s2", ["P5", "P6", "P7"]],
  ["s3", ["P1", "P2", "P4"]],
] as const) {
  test(`${serviceId} uses the exact initial provider set`, async () => {
    assert.deepEqual(await assigned((await submitLead(client, input(100, serviceId))).id), expected);
  });
}

test("inactive mandatory provider leaves a pending lead that can be safely retried", async () => {
  await client.provider.update({ where: { id: "P4" }, data: { active: false } });
  const lead = await submitLead(client, input(100, "s3"));
  assert.equal(lead.status, "PENDING");
  assert.match(lead.reason!, /P4 is inactive/);
  assert.deepEqual(await assigned(lead.id), []);
  assert.equal((await client.service.findUniqueOrThrow({ where: { id: "s3" } })).cursor, 0);
  await client.lead.update({ where: { id: lead.id }, data: { createdAt: new Date(Date.now() - 86400000) } });
  await client.provider.update({ where: { id: "P4" }, data: { active: true } });
  const results = await Promise.all([retryLead(client, lead.id), retryLead(secondClient, lead.id)]);
  assert.equal(results.flatMap((result) => result.notifications).length, 3);
  assert.deepEqual(await assigned(lead.id), ["P1", "P2", "P4"]);
  const { items } = await assignments(client, leadFilters.parse({ provider: "P4" }));
  assert.equal(items[0].leadId, lead.id);
  assert.ok(items[0].createdAt > items[0].lead.createdAt);
});

test("exhausted mandatory quota leaves a pending lead and no partial increments", async () => {
  await capped("P1");
  const lead = await submitLead(client, input(100));
  assert.equal(lead.status, "PENDING");
  assert.match(lead.reason!, /P1 has exhausted/);
  assert.equal(await client.providerMonth.count(), 1);
  assert.equal(await client.leadAssignment.count(), 0);
});

test("exhausted and inactive optional providers are skipped, insufficient capacity stays pending", async () => {
  await capped("P2");
  const first = await submitLead(client, input(100));
  assert.deepEqual(await assigned(first.id), ["P1", "P3", "P4"]);
  await client.provider.update({ where: { id: "P3" }, data: { active: false } });
  const second = await submitLead(client, input(101));
  assert.equal(second.status, "PENDING");
  assert.equal(await client.leadAssignment.count(), 3);
});

test("twenty concurrent cross-service requests cannot consume the same final quota slot", async () => {
  await capped("P1", 9);
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) =>
    submitLead(i % 2 ? secondClient : client, input(100 + i, i % 2 ? "s1" : "s3"))));
  assert.equal(results.filter((result) => result.status === "ALLOCATED").length, 1);
  assert.equal((await usage("P1")).allocated, 10);
  assert.equal(await client.leadAssignment.count(), 3);
  assert.equal(await client.lead.count({ where: { status: "PENDING" } }), 19);
});

test("twenty concurrent duplicates create exactly one lead and one assignment set", async () => {
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => submitLead(client, input(100))));
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  for (const result of results) if (result.status === "rejected") assert.ok(code("DUPLICATE_LEAD")(result.reason));
  assert.equal(await client.lead.count(), 1);
  assert.equal(await client.leadAssignment.count(), 3);
});

test("monthly usage is capped under load and a previous month does not count", async () => {
  const now = new Date();
  const previousMonth = monthOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)));
  await client.providerMonth.create({ data: { providerId: "P1", month: previousMonth, allocated: 10, allowanceUsed: 10 } });
  await Promise.all(Array.from({ length: 20 }, (_, i) => submitLead(client, input(100 + i))));
  assert.equal(await client.lead.count({ where: { status: "ALLOCATED" } }), 10);
  assert.equal(await client.leadAssignment.count(), 30);
  assert.equal((await usage("P1")).allocated, 10);
  const provider = (await providers(client)).find(({ id }) => id === "P1");
  assert.equal(provider?.allocated, 10);
  assert.equal(provider?.remaining, 0);
  assert.equal(provider?.totalReceived, 20);
  assert.equal(await client.providerMonth.count({ where: { allocated: { gt: 10 } } }), 0);
});

test("a rejected assignment rolls back the lead, usage, cursor, and queued notifications", async () => {
  const table = `"${schema}"."LeadAssignment"`;
  await client.$executeRawUnsafe(`ALTER TABLE ${table} ADD CONSTRAINT test_assignment_failure CHECK ("providerId" <> 'P3')`);
  try {
    await assert.rejects(submitLead(client, input(100)));
    assert.equal(await client.lead.count(), 0);
    assert.equal(await client.leadAssignment.count(), 0);
    assert.equal(await client.providerMonth.count(), 0);
    assert.equal(await client.notificationLog.count(), 0);
    assert.equal((await client.service.findUniqueOrThrow({ where: { id: "s1" } })).cursor, 0);
  } finally {
    await client.$executeRawUnsafe(`ALTER TABLE ${table} DROP CONSTRAINT test_assignment_failure`);
  }
});

test("lead and fair round-robin position persist across a fresh application process", async () => {
  const first = await submitLead(client, input(100));
  const output = run(["--import", "tsx", resolve("tests/restart-probe.ts"), first.id]);
  const result = JSON.parse(output);
  assert.equal(result.original, "ALLOCATED");
  assert.deepEqual(await assigned(result.next), ["P1", "P2", "P4"]);
  const third = await submitLead(client, input(102));
  assert.deepEqual(await assigned(third.id), ["P1", "P3", "P4"]);
});

test("signed event replay and a different success event cannot reset a finalized payment", async () => {
  await submitLead(client, input(100));
  const { paymentId, status } = await subscribe(client, "P1");
  assert.equal(status, "PENDING");
  const event = paymentEvent(paymentId);
  const results = await Promise.all([event.send(), event.send(secondClient)]);
  assert.equal(results.filter((result) => result.duplicate).length, 1);
  assert.equal((await usage("P1")).allowanceUsed, 0);
  assert.equal((await usage("P1")).allocated, 1);
  await submitLead(client, input(101));
  assert.equal((await event.send()).duplicate, true);
  assert.equal((await paymentEvent(paymentId).send()).outcome, "ALREADY_FINALIZED");
  assert.equal((await usage("P1")).allowanceUsed, 1);
  assert.equal(await client.paymentEvent.count(), 2);
});

test("invalid or tampered signatures cannot change payment status", async () => {
  const { paymentId } = await subscribe(client, "P1");
  const event = paymentEvent(paymentId);
  await assert.rejects(
    paymentWebhook(client, Buffer.concat([event.raw, Buffer.from(" ")]), signPayment(event.raw), "payment.succeeded"),
    code("INVALID_SIGNATURE"),
  );
  assert.equal(await client.paymentEvent.count(), 0);
  assert.equal((await client.subscription.findUniqueOrThrow({ where: { id: paymentId } })).status, "PENDING");
});

test("failed payment is logged and never activates or changes usage", async () => {
  await capped("P5", 4);
  const { paymentId } = await subscribe(client, "P5");
  assert.equal((await paymentEvent(paymentId, "payment.failed").send()).outcome, "FAILED");
  assert.equal((await paymentEvent(paymentId).send()).outcome, "ALREADY_FINALIZED");
  assert.equal((await client.subscription.findUniqueOrThrow({ where: { id: paymentId } })).status, "FAILED");
  assert.equal((await usage("P5")).allowanceUsed, 4);
});

test("verified payment refreshes the allowance without exceeding the calendar-month cap", async () => {
  await capped("P1");
  const { paymentId } = await subscribe(client, "P1");
  await paymentEvent(paymentId).send();
  assert.equal((await usage("P1")).allowanceUsed, 0);
  assert.equal((await submitLead(client, input(100))).status, "PENDING");
});

test("notification failure and concurrent retry retain assignments and log separate attempts", async () => {
  const lead = await submitLead(client, input(100));
  const [id] = lead.notifications;
  assert.equal((await sendNotification(client, id, async () => { throw new Error("Simulated provider outage"); })).status, "FAILED");
  let deliveries = 0;
  const deliver = async () => {
    deliveries++;
    return { status: "SIMULATED" as const, detail: "Test delivery" };
  };
  await Promise.all([sendNotification(client, id, deliver), sendNotification(secondClient, id, deliver)]);
  assert.equal(deliveries, 1);
  const log = await client.notificationLog.findUniqueOrThrow({ where: { id }, include: { attempts: true } });
  assert.equal(log.status, "SIMULATED");
  assert.equal(log.attemptCount, 2);
  assert.equal(log.attempts.length, 2);
  assert.deepEqual(await assigned(lead.id), ["P1", "P2", "P3"]);
});

test("assigned leads support search, provider filtering, and pagination", async () => {
  await Promise.all(Array.from({ length: 4 }, (_, i) => submitLead(client, input(100 + i))));
  const results = await assignments(client, leadFilters.parse({ search: "diya", service: "s1" }));
  assert.equal(results.total, 12);
  assert.equal(results.items.length, 8);
  const pageTwo = await assignments(client, leadFilters.parse({ search: "diya", service: "s1", page: 2 }));
  assert.equal(pageTwo.items.length, 4);
  assert.equal((await assignments(client, leadFilters.parse({ search: "2025550100", provider: "P1" }))).total, 1);
});
