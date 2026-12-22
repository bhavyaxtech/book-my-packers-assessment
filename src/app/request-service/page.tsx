import type { Metadata } from "next";
import { LeadForm } from "@/components/lead-form";

export const metadata: Metadata = { title: "Request service" };

export default function RequestPage() {
  return <div className="narrow">
    <div className="page-head"><div><p className="eyebrow">For customers</p><h1>Request a service</h1><p>Tell us what you need and we’ll route your request to eligible providers.</p></div></div>
    <LeadForm />
  </div>;
}
