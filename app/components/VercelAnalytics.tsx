"use client";

import { Analytics } from "@vercel/analytics/next";
import { stripHash } from "@/lib/analytics";

export default function VercelAnalytics() {
  return <Analytics beforeSend={(event) => ({ ...event, url: stripHash(event.url) })} />;
}
