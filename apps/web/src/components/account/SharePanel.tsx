"use client";

import { buildAccountShareText } from "../../utils/share";
import { PanelSection } from "../PanelSection";
import { ShareButton } from "../share/ShareButton";

interface SharePanelProps {
  streakCount: number;
  completionRate: number;
}

/** The player's streak and completion rate; hidden until there is either. */
export function SharePanel({ streakCount, completionRate }: SharePanelProps) {
  const buildText = (siteUrl: string) =>
    buildAccountShareText({ streak: streakCount, completionRate, siteUrl });
  if (buildText("") === null) return null;

  return (
    <PanelSection innerClassName="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-paper">
          Share your progress
        </h2>
        <p className="text-base text-muted">
          Your streak and how many of your games you finished.
        </p>
      </div>
      <ShareButton
        label="Share progress"
        buildText={() => buildText(window.location.origin) ?? ""}
      />
    </PanelSection>
  );
}
