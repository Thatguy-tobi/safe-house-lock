// Continuous mode: a sign is accepted once the same confident prediction is seen on N consecutive frames.
// The same sign cannot be accepted twice in a row unless the prediction changes in between
// (dropping the hand = 'nothing'), which is how double letters are entered from a video stream.

export interface StabilizerUpdate {
  accepted: string | null; // label accepted on this frame, if any
  candidate: string | null; // confident label currently being held
  progress: number; // 0..1 towards acceptance
}

export class Stabilizer {
  private history: (string | null)[] = [];
  private lastAccepted: string | null = null;

  constructor(public frames: number) {}

  push(label: string, conf: number, threshold: number): StabilizerUpdate {
    const key = conf >= threshold ? label : null;
    this.history = [...this.history, key].slice(-this.frames);
    let run = 0;
    for (let i = this.history.length - 1; i >= 0 && this.history[i] === key; i--) run++;

    if (key === null || key === this.lastAccepted) {
      return { accepted: null, candidate: key, progress: 0 };
    }
    if (run >= this.frames) {
      this.lastAccepted = key;
      return { accepted: key, candidate: key, progress: 1 };
    }
    return { accepted: null, candidate: key, progress: run / this.frames };
  }

  /** Full reset: the next steady sign is accepted even if it equals the last one. */
  reset() {
    this.history = [];
    this.lastAccepted = null;
  }

  /** After a decision: forget the hold, but the sign still being held must change before it counts again. */
  rearm(currentLabel: string | null) {
    this.history = [];
    this.lastAccepted = currentLabel;
  }
}
