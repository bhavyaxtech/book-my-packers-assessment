import { db } from "@/lib/db";
import { endpoint, ok, rawBody } from "@/lib/http";
import { paymentWebhook } from "@/lib/payments";

export function POST(request: Request) {
  return endpoint(async () => ok(await paymentWebhook(
    db(), await rawBody(request), request.headers.get("x-webhook-signature"), "payment.succeeded",
  )));
}
