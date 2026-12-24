"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { useAccount } from "../../hooks/useAccount";

/** Signs out, then leaves the account page. The phone header has no room for it. */
export function LogOutButton() {
  const { account, error, logout } = useAccount();
  const router = useRouter();
  const asked = useRef(false);

  useEffect(() => {
    if (asked.current && !account.authenticated) router.push("/");
  }, [account.authenticated, router]);

  return (
    <>
      <button
        type="button"
        className="inline-flex min-h-11 items-center text-sm font-semibold text-paper underline"
        onClick={() => {
          asked.current = true;
          void logout();
        }}
      >
        Log out
      </button>
      {error ? (
        <p role="alert" className="text-sm text-danger-ink">
          {error}
        </p>
      ) : null}
    </>
  );
}
