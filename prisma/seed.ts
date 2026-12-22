import "dotenv/config";
import { databaseClient } from "../src/lib/prisma";

const db = databaseClient(process.env.DIRECT_URL || process.env.DATABASE_URL);

async function seed() {
  await db.$transaction(async (tx) => {
    for (let index = 1; index <= 3; index++) {
      const id = `s${index}`;
      await tx.service.upsert({ where: { id }, create: { id, name: `Service ${index}` }, update: {} });
    }
    for (let index = 1; index <= 8; index++) {
      const id = `P${index}`;
      await tx.provider.upsert({ where: { id }, create: { id, name: id }, update: {} });
      for (const serviceId of [index <= 4 ? "s1" : "s2", "s3"]) {
        const mandatory = serviceId === "s3" ? index === 1 || index === 4 : index === 1 || index === 5;
        await tx.providerService.upsert({
          where: { serviceId_providerId: { serviceId, providerId: id } },
          create: { serviceId, providerId: id, mandatory },
          update: { mandatory },
        });
      }
    }
  });
}

seed().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
