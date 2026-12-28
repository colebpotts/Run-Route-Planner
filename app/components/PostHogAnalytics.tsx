"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import posthog from "posthog-js";
import { cleanProperties } from "@/lib/analytics";

let hasInitializedPostHog = false;

export default function PostHogAnalytics() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    const apiKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;
    if (!apiKey || hasInitializedPostHog) return;

    posthog.init(apiKey, {
      api_host:
        process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com",
      capture_pageview: false,
      capture_pageleave: true,
      autocapture: true,
      // Shared links hold an exact start point after the "#". Drop it from
      // every URL before anything is sent.
      before_send: (event) => {
        if (!event) return event;
        event.properties = cleanProperties(event.properties) ?? {};
        event.$set = cleanProperties(event.$set);
        event.$set_once = cleanProperties(event.$set_once);
        return event;
      },
    });

    hasInitializedPostHog = true;
  }, []);

  useEffect(() => {
    if (!hasInitializedPostHog) return;

    const query = searchParams?.toString();
    const url = query ? `${pathname}?${query}` : pathname;

    posthog.capture("$pageview", {
      $current_url: url,
    });
  }, [pathname, searchParams]);

  return null;
}
