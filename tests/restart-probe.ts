import { databaseClient } from "../src/lib/prisma";
import { submitLead } from "../src/lib/allocation";
import { leadInput } from "../src/lib/validation";

const client = databaseClient(process.env.DATABASE_URL);

async function main() {
  const existing = await client.lead.findUniqueOrThrow({ where: { id: process.argv[2] } });
  const lead = await submitLead(client, leadInput.parse({
    name: "Mira Reddy", mobile: "+12025550101", city: "Hyderabad", serviceId: "s1", description: "Request after restart.",
  }));
  process.stdout.write(JSON.stringify({ original: existing.status, next: lead.id }));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => client.$disconnect());
