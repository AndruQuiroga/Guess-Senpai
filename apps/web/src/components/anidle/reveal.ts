const STAGGER_MS = 70;

/** Keyframes for the staggered reveal of a new guess. */
export const REVEAL_CSS = `
@keyframes anidle-reveal {
  from { opacity: 0; transform: rotateX(80deg) scale(0.9); }
  to { opacity: 1; transform: none; }
}
.anidle-reveal { animation: anidle-reveal 380ms ease-out backwards; }
@media (prefers-reduced-motion: reduce) {
  .anidle-reveal { animation: none; }
}
`;

/** Props for the nth revealed cell; null leaves it still. */
export function revealProps(index: number | null) {
  return index != null
    ? {
        className: "anidle-reveal",
        style: { animationDelay: `${index * STAGGER_MS}ms` },
      }
    : { className: "", style: undefined };
}
