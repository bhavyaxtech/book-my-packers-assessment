import { db } from "@/lib/db";
import { endpoint, ok } from "@/lib/http";

export function GET() {
  return endpoint(async () => ok(await db().service.findMany({
    orderBy: { id: "asc" }, select: { id: true, name: true },
  })));
}
