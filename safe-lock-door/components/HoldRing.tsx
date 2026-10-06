'use client';

interface Props {
  progress: number; // 0..1
  tone: 'idle' | 'low' | 'good';
  glyph: string;
}

/** Fills up while the agent holds a sign steady; full ring = sign accepted. */
export default function HoldRing({ progress, tone, glyph }: Props) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className={`ring ${tone}`}>
      <svg viewBox="0 0 80 80" width="88" height="88" aria-hidden>
        <circle cx="40" cy="40" r={r} className="ring-track" />
        <circle
          cx="40"
          cy="40"
          r={r}
          className="ring-fill"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(1, Math.max(0, progress)))}
          transform="rotate(-90 40 40)"
        />
      </svg>
      <span className="ring-glyph">{glyph}</span>
    </div>
  );
}
