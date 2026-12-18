"use client";

import { useEffect } from "react";
import { initSentryClient } from "@/lib/sentry-client";

/** Starts browser error tracking once after hydration when a DSN is configured. */
export function SentryInit() {
  useEffect(() => {
    void initSentryClient();
  }, []);
  return null;
}
