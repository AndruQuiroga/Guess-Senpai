"use client";

import { PanelSection } from "../../components/PanelSection";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";

export default function LoginPage() {
  const handleConnect = () => {
    const redirectTarget = `${window.location.origin}/`;
    const url = new URL(`${API_BASE}/auth/anilist/login`);
    url.searchParams.set("redirect_to", redirectTarget);
    window.location.href = url.toString();
  };

  return (
    <div className="mx-auto max-w-lg">
      <PanelSection innerClassName="space-y-8 text-muted">
        <header className="space-y-3">
          <h1 className="text-3xl font-display font-semibold tracking-tight text-paper sm:text-4xl">
            Connect AniList
          </h1>
          <p className="text-base leading-relaxed">
            Link your AniList account to sync progress and streaks across
            devices, and to practise Unlimited Anidle with anime from your own
            list.
          </p>
        </header>
        <div className="space-y-3">
          <button
            type="button"
            className="inline-flex w-full items-center justify-center rounded-lg border border-signal bg-signal hover:bg-signal-hover px-6 py-3 text-base font-semibold text-signal-ink transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-300"
            onClick={handleConnect}
          >
            Continue with AniList
          </button>
          <p className="text-xs leading-relaxed text-muted">
            You&apos;ll be redirected to AniList to approve access. GuessSenpai
            uses it once, to read your name and picture, and doesn&apos;t keep
            it. Practising from your list needs a public AniList profile.
          </p>
        </div>
      </PanelSection>
    </div>
  );
}
