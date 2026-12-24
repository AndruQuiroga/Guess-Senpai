import type { Metadata, Viewport } from "next";

import PrimaryNav from "../components/PrimaryNav";
import ServiceWorkerRegistrar from "../components/ServiceWorkerRegistrar";
import "../styles/globals.css";
import { DailyAvailabilityProvider } from "../hooks/useDailyAvailability";

// Static pages read this while building, so the image build needs SITE_URL too:
// without it their link previews point at localhost.
const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  process.env.SITE_URL ??
  "http://localhost:3000";

const metadataBase = (() => {
  try {
    return new URL(siteUrl);
  } catch {
    return new URL("http://localhost:3000");
  }
})();

/** Made by scripts/render-brand.mjs. */
const LINK_PREVIEW = {
  url: "/og.png",
  width: 1200,
  height: 630,
  alt: "GuessSenpai: daily anime puzzles",
};

export const metadata: Metadata = {
  metadataBase,
  title: {
    default: "GuessSenpai · Daily anime puzzles",
    template: "%s · GuessSenpai",
  },
  description:
    "Two anime puzzles a day: work out the title from clues, then name it from a zoomed-in poster. New at 00:00 UTC, free, and no account needed.",
  applicationName: "GuessSenpai",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "GuessSenpai",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", type: "image/x-icon", sizes: "16x16 32x32 48x48" },
      { url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" },
    ],
    apple: { url: "/icons/apple-touch-icon.png", sizes: "180x180" },
  },
  // Pages set only their own title and description; Next copies those into the
  // link preview, and the image stays the same everywhere.
  openGraph: {
    type: "website",
    siteName: "GuessSenpai",
    locale: "en_US",
    images: [LINK_PREVIEW],
  },
  twitter: { card: "summary_large_image", images: [LINK_PREVIEW] },
};

export const viewport: Viewport = {
  // Browser chrome colour must be a literal; mirrors the --ink token.
  themeColor: "#171819",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const today = new Date().toISOString().slice(0, 10);

  return (
    <html lang="en" className="dark">
      <body className="min-h-screen antialiased selection:bg-signal selection:text-signal-ink">
        <ServiceWorkerRegistrar />
        <DailyAvailabilityProvider>
          <a href="#main-content" className="skip-link">
            Skip to content
          </a>
          <div className="min-h-screen md:flex">
            <PrimaryNav archiveDate={today} />
            <div className="flex min-w-0 flex-1 flex-col">
              <main
                id="main-content"
                tabIndex={-1}
                className="mx-auto w-full max-w-5xl flex-1 px-4 pb-10 pt-5 sm:px-6 md:pt-8 lg:px-10 has-[[data-layout=wide]]:max-w-[96rem]"
              >
                {children}
              </main>
              <footer className="mx-auto w-full max-w-5xl border-t border-line px-4 py-4 text-sm text-muted sm:px-6 lg:px-10">
                <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <span>
                    © {new Date().getFullYear()} GuessSenpai · Built with
                    AniList &amp; AnimeThemes data.
                  </span>
                  <a
                    href="mailto:support@guessenpai.app"
                    className="inline-flex min-h-11 items-center hover:text-paper"
                  >
                    support@guessenpai.app
                  </a>
                </div>
              </footer>
            </div>
          </div>
        </DailyAvailabilityProvider>
      </body>
    </html>
  );
}
