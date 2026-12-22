import type { Metadata } from "next";
import Link from "next/link";
import { Layers3 } from "lucide-react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Prowider | Service request routing", template: "%s | Prowider" },
  description: "Submit a service request and automatically route it to eligible providers.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <div className="wrap nav">
            <Link href="/" className="brand"><span><Layers3 size={18} /></span>Prowider</Link>
            <nav aria-label="Primary navigation">
              <Link href="/request-service">Request service</Link>
              <Link href="/dashboard">Dashboard</Link>
              <Link href="/test-tools">Test tools</Link>
            </nav>
          </div>
        </header>
        <main className="wrap main">{children}</main>
        <footer className="site-footer"><div className="wrap">Prowider <span>Service request routing</span></div></footer>
      </body>
    </html>
  );
}
