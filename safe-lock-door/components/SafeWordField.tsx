'use client';

export type FieldPhase = 'input' | 'granted' | 'denied' | 'locked';

interface Props {
  count: number;
  phase: FieldPhase;
  lastAction: 'add' | 'del' | null;
}

/** The big masked input: one asterisk per accepted sign, never the letter itself. */
export default function SafeWordField({ count, phase, lastAction }: Props) {
  return (
    <div className={`field ${phase}`} aria-label={`${count} characters entered`}>
      {count === 0 && phase === 'input' && <span className="placeholder">Sign your safe word</span>}
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={`star ${i === count - 1 && lastAction === 'add' ? 'fresh' : ''}`}>
          *
        </span>
      ))}
      {phase === 'input' && <span className="caret" />}
    </div>
  );
}
