// The same rules as SafeHouseLock in the notebook, ported to TypeScript.
import { LockConfig, sha256Hex } from './config';

export type LogResult = 'GRANTED' | 'DENIED' | 'LOCKOUT' | 'RESET';

export interface LogEntry {
  time: string;
  result: LogResult;
  agentId: string;
  codename: string;
  wordLength: number; // the door never stores or shows the letters themselves
  minConfidence: number | null;
  unclearSigns: number;
  reason: string;
}

export type FeedKind = 'ignored' | 'unclear' | 'deleted' | 'empty-delete' | 'letter' | 'decided';

export interface FeedOutcome {
  kind: FeedKind;
  message: string;
  decision?: LogEntry;
}

export class SafeHouseLock {
  letters: string[] = [];
  unclear = 0;
  failedStreak = 0;
  lockedOut = false;
  private confidences: number[] = [];
  private thr: number;

  constructor(
    private cfg: LockConfig,
    private onEntry: (entry: LogEntry) => void = () => {},
  ) {
    this.thr = cfg.threshold;
  }

  get threshold() {
    return this.thr;
  }

  /** Demo setting: change the confidence threshold (lower = fewer re-signs, but less secure). */
  setThreshold(t: number) {
    this.thr = t;
  }

  /** Process one recognised sign. */
  async feed(label: string, conf: number): Promise<FeedOutcome> {
    if (this.lockedOut) {
      return { kind: 'decided', message: 'Lockout active', decision: this.decide(false, 'lockout active - attempt refused', '', '', false) };
    }
    if (label === 'nothing') return { kind: 'ignored', message: 'No hand in view' };
    if (conf < this.thr) {
      this.unclear += 1;
      if (this.unclear >= this.cfg.max_unclear) {
        return { kind: 'decided', message: 'Too many unclear signs', decision: this.decide(false, `too many unclear signs (${this.unclear})`) };
      }
      return { kind: 'unclear', message: `Not sure — please sign that again (${this.unclear}/${this.cfg.max_unclear})` };
    }
    this.confidences.push(conf);
    if (label === 'del') {
      if (!this.letters.length) return { kind: 'empty-delete', message: 'Nothing to erase' };
      this.letters.pop();
      return { kind: 'deleted', message: 'Last character erased' };
    }
    if (label === 'space') {
      // An empty submission is not an attempt (e.g. the agent is still holding 'space' after the last result).
      if (!this.letters.length) return { kind: 'ignored', message: 'Nothing to submit yet' };
      return this.checkWord();
    }
    this.letters.push(label);
    if (this.letters.length > this.cfg.max_word_len) {
      return { kind: 'decided', message: 'Too long', decision: this.decide(false, 'word too long') };
    }
    return { kind: 'letter', message: 'Sign accepted' };
  }

  /** The agent stopped without the end-of-word (space) sign. */
  timeout(): LogEntry | null {
    if (!this.letters.length && !this.unclear) {
      this.resetAttempt();
      return null;
    }
    return this.decide(false, 'timed out - no end-of-word (space) sign');
  }

  supervisorReset() {
    this.lockedOut = false;
    this.failedStreak = 0;
    this.resetAttempt();
    this.write(this.entry('RESET', '', '', 'lockout cleared by supervisor'));
  }

  private async checkWord(): Promise<FeedOutcome> {
    const word = this.letters.join('');
    const hash = await sha256Hex(`${this.cfg.hash.salt}:${word}`);
    const agent = this.cfg.registry.find((a) => a.safe_word_sha256 === hash);
    const decision = agent
      ? this.decide(true, 'safe word matched', agent.agent_id, agent.codename)
      : this.decide(false, 'word not in registry');
    return { kind: 'decided', message: agent ? 'Access granted' : 'Access denied', decision };
  }

  private resetAttempt() {
    this.letters = [];
    this.confidences = [];
    this.unclear = 0;
  }

  private entry(result: LogResult, agentId: string, codename: string, reason: string): LogEntry {
    return {
      time: new Date().toISOString(),
      result,
      agentId,
      codename,
      wordLength: this.letters.length,
      minConfidence: this.confidences.length ? Math.min(...this.confidences) : null,
      unclearSigns: this.unclear,
      reason,
    };
  }

  private decide(granted: boolean, reason: string, agentId = '', codename = '', countFailure = true): LogEntry {
    const e = this.entry(granted ? 'GRANTED' : 'DENIED', agentId, codename, reason);
    this.write(e);
    if (granted) {
      this.failedStreak = 0;
    } else if (countFailure) {
      this.failedStreak += 1;
      if (this.failedStreak >= this.cfg.max_failed_attempts && !this.lockedOut) {
        this.lockedOut = true;
        this.write(this.entry('LOCKOUT', '', '', `${this.failedStreak} failed attempts in a row - supervisor reset required`));
      }
    }
    this.resetAttempt();
    return e;
  }

  private write(e: LogEntry) {
    this.onEntry(e);
  }
}
