import { useSyncExternalStore } from "react";

/** Below Tailwind's `sm` breakpoint (640px). */
const PHONE_QUERY = "(max-width: 639.98px)";

const phoneQuery = () =>
  typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia(PHONE_QUERY)
    : null;

function subscribe(onChange: () => void) {
  const query = phoneQuery();
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

/** True on phone-width screens, so only one guess layout is ever rendered. */
export function usePhoneLayout(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => phoneQuery()?.matches ?? false,
    () => false,
  );
}
