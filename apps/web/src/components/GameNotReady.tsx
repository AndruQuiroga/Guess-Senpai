"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { useDailyAvailability } from "../hooks/useDailyAvailability";
import { DailyNotReady } from "./DailyNotReady";

/** Not-ready state for server-rendered pages: reloads their data in place. */
export function GameNotReady({ heading = null }: { heading?: string | null }) {
  const router = useRouter();
  const { published, refresh } = useDailyAvailability();

  // The set may also be published by someone else's request.
  const wasUnpublished = useRef(false);
  useEffect(() => {
    if (published === false) wasUnpublished.current = true;
    else if (published && wasUnpublished.current) {
      wasUnpublished.current = false;
      router.refresh();
    }
  }, [published, router]);

  return (
    <DailyNotReady
      heading={heading}
      onReady={() => {
        void refresh();
        router.refresh();
      }}
    />
  );
}
