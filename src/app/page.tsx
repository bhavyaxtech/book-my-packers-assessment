import Link from "next/link";
import { CircleCheck, ClipboardList, GitFork, Gauge, Layers3, UsersRound } from "lucide-react";

const features = [
  { icon: ClipboardList, title: "One request per service", detail: "Customers submit their contact details once per service and receive a reference they can keep." },
  { icon: GitFork, title: "Fair provider selection", detail: "Required providers are included and the remaining slots rotate among eligible providers." },
  { icon: Gauge, title: "Live quota tracking", detail: "Operators can see provider capacity, review pending requests, and retry failed deliveries." },
];

export default function Page() {
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Lead generation & distribution</p>
          <h1>Service requests,<br />routed automatically.</h1>
          <p>Submit a request and Prowider routes it to three eligible providers based on the service and their available capacity.</p>
          <div className="actions">
            <Link className="button primary" href="/request-service">Request a service</Link>
            <Link className="button secondary" href="/dashboard">Open dashboard</Link>
          </div>
        </div>
        <div className="flow" aria-label="Request routing workflow">
          <div className="flow-heading"><Layers3 size={18} /> How routing works</div>
          <div className="flow-step"><span><ClipboardList size={20} /></span><div><strong>Customer request</strong><small>Contact details and service type</small></div></div>
          <div className="flow-connector" />
          <div className="flow-step"><span><GitFork size={20} /></span><div><strong>Provider selection</strong><small>Eligibility, rotation, and monthly quota</small></div></div>
          <div className="flow-connector" />
          <div className="flow-step last"><span><UsersRound size={20} /></span><div><strong>Three assignments</strong><small>Stored together and ready for delivery</small></div><CircleCheck size={19} className="flow-check" /></div>
        </div>
      </section>
      <section className="feature-grid" aria-label="Features">
        {features.map(({ icon: Icon, title, detail }) => (
          <article className="panel feature" key={title}><span className="icon-tile"><Icon size={20} /></span><h2>{title}</h2><p>{detail}</p></article>
        ))}
      </section>
    </>
  );
}
