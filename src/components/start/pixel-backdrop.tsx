/** Spread evenly without looking lined up: each step moves by an amount that never repeats. The middle is left to the words. */
const SPARKS = Array.from({ length: 72 }, (_, i) => ({
  left: (((i + 1) * 0.618) % 1) * 100,
  top: (((i + 1) * 0.755) % 1) * 100,
  delay: (i * 0.37) % 6,
  shape: i % 4 === 0 ? "spark-plus" : "spark-dot",
})).filter(({ left }) => left < 26 || left > 74);

/** Graph paper with sparks that blink where its lines cross. During a chat only the paper stays, away from the text. */
export function PixelBackdrop({ quiet }: { quiet: boolean }) {
  return (
    <div aria-hidden className={`graph-paper pointer-events-none absolute inset-0 -z-10 overflow-hidden ${quiet ? "graph-paper-quiet" : ""}`}>
      {!quiet && SPARKS.map(({ left, top, delay, shape }) => (
        <i key={left} className={`spark bg-muted ${shape}`} style={{ left: `round(${left}cqw, 32px)`, top: `round(${top}cqh, 32px)`, animationDelay: `-${delay}s` }} />
      ))}
    </div>
  );
}
