'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { LockConfig, MODEL_DIR, loadConfig, makeDemoConfig } from '@/lib/config';
import { LogEntry, SafeHouseLock } from '@/lib/lock';
import { Stabilizer } from '@/lib/stabilizer';
import { Predictor, createOnnxPredictor, createServerPredictor, modelFileExists } from '@/lib/predictor';
import SafeWordField, { FieldPhase } from './SafeWordField';
import HoldRing from './HoldRing';
import AccessLog from './AccessLog';

const FRAME_INTERVAL_MS = 110; // ~9 predictions per second
const RESULT_HOLD_MS = 3500; // how long GRANTED / DENIED stays on screen
const IDLE_TIMEOUT_MS = 20000; // mid-word inactivity -> attempt denied (auto mode)
const LOG_KEY = 'safehouse-door-log';
const SERVER_URL = process.env.NEXT_PUBLIC_PREDICT_URL || 'http://localhost:8000';

type Status = 'loading' | 'setup' | 'ready';
type Camera = 'off' | 'starting' | 'on' | 'error';
type Mode = 'auto' | 'manual';
type Tone = 'info' | 'ok' | 'warn' | 'bad';

interface Hud {
  label: string;
  conf: number;
  top: { label: string; p: number }[];
  progress: number;
  candidate: string | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (x: number) => `${Math.round(x * 100)}%`;

function readLog(): LogEntry[] {
  try {
    return JSON.parse(localStorage.getItem(LOG_KEY) || '[]') as LogEntry[];
  } catch {
    return [];
  }
}
function writeLog(entries: LogEntry[]) {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(entries.slice(-200)));
  } catch {
    /* storage unavailable - the log still lives in memory */
  }
}

export default function DoorApp() {
  const [status, setStatus] = useState<Status>('loading');
  const [setupReason, setSetupReason] = useState('');
  const [cfg, setCfg] = useState<LockConfig | null>(null);
  const [predictorName, setPredictorName] = useState('—');
  const [camera, setCamera] = useState<Camera>('off');
  const [cameraError, setCameraError] = useState('');

  const [mode, setMode] = useState<Mode>('auto');
  const [holdFrames, setHoldFrames] = useState(6);
  const [mirrorCapture, setMirrorCapture] = useState(false);
  const [debug, setDebug] = useState(false);
  const [simulator, setSimulator] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [tau, setTau] = useState<number | null>(null); // demo override of the exported threshold

  const [stars, setStars] = useState(0);
  const [lastAction, setLastAction] = useState<'add' | 'del' | null>(null);
  const [phase, setPhase] = useState<FieldPhase>('input');
  const [result, setResult] = useState<LogEntry | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: Tone }>({ text: 'Starting up…', tone: 'info' });
  const [unclear, setUnclear] = useState(0);
  const [hud, setHud] = useState<Hud | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const cropRef = useRef<HTMLCanvasElement | null>(null);
  const lockRef = useRef<SafeHouseLock | null>(null);
  const stabRef = useRef(new Stabilizer(6));
  const predictorRef = useRef<Predictor | null>(null);
  const phaseRef = useRef<FieldPhase>('input');
  const busyRef = useRef(false);
  const lastProgressRef = useRef(Date.now());
  const lastSeenRef = useRef<string | null>(null); // confident label currently in front of the camera
  const threshold = tau ?? cfg?.threshold ?? 0.85;
  const settingsRef = useRef({ mode, mirrorCapture, threshold });
  settingsRef.current = { mode, mirrorCapture, threshold };

  const setPhaseBoth = (p: FieldPhase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  const appendLog = useCallback((e: LogEntry) => {
    setLog((prev) => {
      const next = [...prev, e];
      writeLog(next);
      return next;
    });
  }, []);

  // ---------------------------------------------------------------- start-up: config + model
  const initLock = useCallback(
    (c: LockConfig) => {
      lockRef.current = new SafeHouseLock(c, appendLog);
      setCfg(c);
    },
    [appendLog],
  );

  useEffect(() => {
    setLog(readLog());
    (async () => {
      const c = await loadConfig();
      if (!c) {
        setSetupReason('lock_config.json was not found in public/model/.');
        setStatus('setup');
        return;
      }
      initLock(c);
      try {
        const onnxUrl = `${MODEL_DIR}/${c.onnx_file || 'model.onnx'}`;
        let predictor: Predictor;
        if (await modelFileExists(onnxUrl)) {
          setMessage({ text: 'Loading the sign recognizer…', tone: 'info' });
          predictor = await createOnnxPredictor(onnxUrl, c.img_size);
        } else {
          predictor = await createServerPredictor(SERVER_URL);
        }
        predictorRef.current = predictor;
        setPredictorName(predictor.name);
        setStatus('ready');
      } catch (err) {
        setSetupReason(`model.onnx could not be loaded and no fallback server answered at ${SERVER_URL}. (${String(err).slice(0, 160)})`);
        setStatus('setup');
      }
    })();
  }, [initLock]);

  const startSimulatorOnly = async () => {
    if (!lockRef.current) initLock(await makeDemoConfig());
    setPredictorName('keyboard simulator');
    setSimulator(true);
    setStatus('ready');
    setMessage({ text: 'Simulator: type letters, Backspace = del, Enter = space', tone: 'info' });
  };

  // ---------------------------------------------------------------- camera
  const startCamera = useCallback(async () => {
    setCamera('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      const v = videoRef.current!;
      v.srcObject = stream;
      await v.play();
      setCamera('on');
      setMessage({ text: 'Ready — sign your safe word', tone: 'info' });
    } catch (err) {
      setCamera('error');
      setCameraError(String(err));
      setMessage({ text: 'Camera unavailable — allow camera access and press Retry', tone: 'warn' });
    }
  }, []);

  useEffect(() => {
    if (status === 'ready' && predictorRef.current && camera === 'off') startCamera();
  }, [status, camera, startCamera]);

  useEffect(() => {
    const v = videoRef.current;
    return () => {
      const stream = v?.srcObject as MediaStream | null;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    stabRef.current.frames = holdFrames;
  }, [holdFrames]);

  // ---------------------------------------------------------------- lock interaction
  const finishResult = useCallback(() => {
    const lock = lockRef.current!;
    setResult(null);
    setStars(0);
    setUnclear(0);
    setLastAction(null);
    stabRef.current.rearm(lastSeenRef.current); // a sign still held from the last attempt must change first
    lastProgressRef.current = Date.now();
    if (lock.lockedOut) {
      setPhaseBoth('locked');
      setMessage({ text: 'Door locked down — supervisor reset required', tone: 'bad' });
    } else {
      setPhaseBoth('input');
      setMessage({ text: 'Ready — sign your safe word', tone: 'info' });
    }
  }, []);

  const showDecision = useCallback(
    (entry: LogEntry) => {
      setStars(entry.wordLength);
      setResult(entry);
      const granted = entry.result === 'GRANTED';
      setPhaseBoth(granted ? 'granted' : 'denied');
      setMessage(
        granted
          ? { text: `Access granted — welcome, ${entry.codename}`, tone: 'ok' }
          : { text: `Access denied — ${entry.reason}`, tone: 'bad' },
      );
      setTimeout(finishResult, RESULT_HOLD_MS);
    },
    [finishResult],
  );

  const applySign = useCallback(
    async (label: string, conf: number) => {
      const lock = lockRef.current;
      if (!lock || busyRef.current || phaseRef.current !== 'input') return;
      busyRef.current = true;
      try {
        const out = await lock.feed(label, conf);
        setUnclear(lock.unclear);
        switch (out.kind) {
          case 'letter':
            setStars(lock.letters.length);
            setLastAction('add');
            lastProgressRef.current = Date.now();
            setMessage({ text: 'Sign accepted', tone: 'ok' });
            break;
          case 'deleted':
            setStars(lock.letters.length);
            setLastAction('del');
            lastProgressRef.current = Date.now();
            setMessage({ text: 'Last character erased', tone: 'info' });
            break;
          case 'empty-delete':
            setMessage({ text: 'Nothing to erase', tone: 'info' });
            break;
          case 'unclear':
            setMessage({ text: out.message, tone: 'warn' });
            break;
          case 'ignored':
            if (label !== 'nothing') setMessage({ text: out.message, tone: 'info' });
            else if (settingsRef.current.mode === 'manual') setMessage({ text: 'No hand seen — try again', tone: 'info' });
            break;
          case 'decided':
            if (out.decision) showDecision(out.decision);
            break;
        }
      } finally {
        busyRef.current = false;
      }
    },
    [showDecision],
  );

  const classifyFrame = useCallback(async () => {
    const v = videoRef.current;
    const predictor = predictorRef.current;
    if (!v || !predictor || !cfg || v.videoWidth === 0) return null;
    const size = cfg.img_size;
    if (!cropRef.current) {
      cropRef.current = document.createElement('canvas');
      cropRef.current.width = size;
      cropRef.current.height = size;
    }
    const canvas = cropRef.current;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const full = Math.min(v.videoWidth, v.videoHeight);
    const m = full * 0.015; // same 1.5% edge trim as the notebook (BORDER_KEEP = 0.97)
    const s = full - 2 * m;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (settingsRef.current.mirrorCapture) ctx.setTransform(-1, 0, 0, 1, size, 0);
    ctx.drawImage(v, (v.videoWidth - full) / 2 + m, (v.videoHeight - full) / 2 + m, s, s, 0, 0, size, size);
    const probs = await predictor.predict(canvas);
    const ranked = Array.from(probs)
      .map((p, i) => ({ label: cfg.classes[i], p }))
      .sort((a, b) => b.p - a.p);
    return { label: ranked[0].label, conf: ranked[0].p, top: ranked.slice(0, 3) };
  }, [cfg]);

  // ---------------------------------------------------------------- recognition loop
  useEffect(() => {
    if (status !== 'ready' || camera !== 'on' || !predictorRef.current || !cfg) return;
    let alive = true;
    (async () => {
      while (alive) {
        const t0 = performance.now();
        if (phaseRef.current === 'input' && !busyRef.current) {
          try {
            const r = await classifyFrame();
            if (r && alive) {
              if (settingsRef.current.mode === 'auto') {
                const thr = settingsRef.current.threshold;
                lastSeenRef.current = r.conf >= thr ? r.label : null;
                const u = stabRef.current.push(r.label, r.conf, thr);
                setHud({ ...r, progress: u.progress, candidate: u.candidate });
                if (u.accepted) await applySign(u.accepted, r.conf);
                const lock = lockRef.current;
                if (lock && lock.letters.length && Date.now() - lastProgressRef.current > IDLE_TIMEOUT_MS) {
                  const entry = lock.timeout();
                  if (entry) showDecision(entry);
                }
              } else {
                setHud({ ...r, progress: 0, candidate: r.conf >= settingsRef.current.threshold ? r.label : null });
              }
            }
          } catch (err) {
            setMessage({ text: `Recognition error: ${String(err).slice(0, 120)}`, tone: 'bad' });
            await sleep(1000);
          }
        }
        await sleep(Math.max(0, FRAME_INTERVAL_MS - (performance.now() - t0)));
      }
    })();
    return () => {
      alive = false;
    };
  }, [status, camera, cfg, classifyFrame, applySign, showDecision]);

  const captureManual = async () => {
    if (phaseRef.current !== 'input' || busyRef.current) return;
    const r = await classifyFrame();
    if (r) await applySign(r.label, r.conf);
  };

  // ---------------------------------------------------------------- keyboard simulator (testing only)
  useEffect(() => {
    if (!simulator) return;
    let queue = Promise.resolve(); // process fast key presses one after another, like signs
    const send = (label: string, conf: number) => {
      queue = queue.then(() => applySign(label, conf));
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t?.tagName === 'SELECT' || (t?.tagName === 'INPUT' && !['checkbox', 'range'].includes((t as HTMLInputElement).type));
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[a-zA-Z]$/.test(e.key)) send(e.key.toUpperCase(), 0.99);
      else if (e.key === 'Backspace') send('del', 0.99);
      else if (e.key === 'Enter') send('space', 0.99);
      else if (e.key === 'Escape') send('nothing', 0.99);
      else if (e.key === '?' || e.key === '1') send('A', 0.3);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [simulator, applySign]);

  const supervisorReset = () => {
    lockRef.current?.supervisorReset();
    finishResult();
  };

  const clearLog = () => {
    setLog([]);
    writeLog([]);
  };

  // ---------------------------------------------------------------- render
  if (status === 'loading') {
    return (
      <main className="center-screen">
        <div className="boot">
          <div className="boot-ring" />
          <p>{message.text}</p>
        </div>
      </main>
    );
  }

  if (status === 'setup') {
    return (
      <main className="center-screen">
        <section className="card setup">
          <p className="eyebrow">Safe house · door 01</p>
          <h1>Model files needed</h1>
          <p className="muted">{setupReason}</p>
          <ol>
            <li>Run the Colab notebook to the end. The export cell writes <code>outputs/door_export/</code> on your Drive.</li>
            <li>
              Download <code>model.onnx</code> and <code>lock_config.json</code> and copy them into{' '}
              <code>safe-lock-door/public/model/</code>.
            </li>
            <li>Refresh this page.</li>
          </ol>
          <p className="muted small">
            ONNX export failed? Use the fallback: <code>python server/predict_server.py path/to/model.keras</code> (see README).
          </p>
          <button className="btn primary" onClick={startSimulatorOnly}>
            Try the interface with the keyboard simulator
          </button>
        </section>
      </main>
    );
  }

  const tauLowered = cfg != null && threshold < cfg.threshold - 1e-9;
  const lockedOut = phase === 'locked';
  const ringTone = !hud ? 'idle' : hud.conf < threshold ? 'low' : hud.candidate === 'nothing' ? 'idle' : 'good';

  return (
    <main className="door">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden />
          <div>
            <p className="eyebrow">Safe house · door 01</p>
            <h1>Sign-language lock</h1>
          </div>
        </div>
        <div className="chips">
          <span className={`chip ${predictorRef.current || simulator ? 'on' : ''}`}>Model · {predictorName}</span>
          <span className={`chip ${camera === 'on' ? 'on' : camera === 'error' ? 'bad' : ''}`}>
            Camera · {simulator && camera !== 'on' ? 'not used' : camera}
          </span>
          <span className={`chip ${tauLowered ? 'warn' : ''}`}>τ · {threshold.toFixed(2)}{tauLowered ? ' (lowered for demo)' : ''}</span>
          <span className={`chip ${lockedOut ? 'bad' : 'on'}`}>{lockedOut ? 'Locked down' : 'Armed'}</span>
          {cfg?.demo && <span className="chip warn">Demo registry</span>}
          <button className="icon-btn" onClick={() => setShowSettings((s) => !s)} aria-label="Settings">
            ⚙
          </button>
        </div>
      </header>

      {showSettings && (
        <section className="card settings">
          <label>
            Mode
            <select value={mode} onChange={(e) => { setMode(e.target.value as Mode); stabRef.current.reset(); }}>
              <option value="auto">Continuous (hold each sign)</option>
              <option value="manual">Manual (press Capture per sign)</option>
            </select>
          </label>
          <label>
            Hold frames <span className="muted">({holdFrames} ≈ {((holdFrames * FRAME_INTERVAL_MS) / 1000).toFixed(1)}s)</span>
            <input type="range" min={3} max={12} value={holdFrames} onChange={(e) => setHoldFrames(+e.target.value)} />
          </label>
          <label>
            Confidence threshold τ <span className="muted">({threshold.toFixed(2)}; exported {cfg?.threshold.toFixed(2) ?? '—'})</span>
            <input
              type="range" min={0.5} max={0.99} step={0.01} value={threshold}
              onChange={(e) => { const t = +e.target.value; setTau(t); lockRef.current?.setThreshold(t); stabRef.current.reset(); }}
            />
            <span className="muted small">Lower = fewer "sign again" prompts, but misread letters get through more easily.</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={mirrorCapture} onChange={(e) => setMirrorCapture(e.target.checked)} />
            Mirror capture (left-handed signer)
          </label>
          <label className="check">
            <input type="checkbox" checked={debug} onChange={(e) => setDebug(e.target.checked)} />
            Presenter view (shows recognised letters — never on a real door)
          </label>
          <label className="check">
            <input type="checkbox" checked={simulator} onChange={(e) => setSimulator(e.target.checked)} />
            Keyboard simulator (A–Z, Backspace = del, Enter = space, Esc = nothing, 1 = unclear)
          </label>
        </section>
      )}

      <div className="grid">
        <section className="card camera-card">
          <div className={`viewport ${phase}`}>
            <video ref={videoRef} className="mirror" muted playsInline />
            {camera !== 'on' && (
              <div className="viewport-msg">
                {camera === 'error' ? (
                  <>
                    <p>Camera unavailable</p>
                    <p className="muted small">{cameraError.slice(0, 140)}</p>
                    <button className="btn" onClick={startCamera}>Retry camera</button>
                  </>
                ) : simulator ? (
                  <p className="muted">Keyboard simulator active</p>
                ) : (
                  <p className="muted">Starting camera…</p>
                )}
              </div>
            )}
            <span className="corner tl" /><span className="corner tr" /><span className="corner bl" /><span className="corner br" />
            {camera === 'on' && phase === 'input' && <div className="scanline" />}
          </div>

          <div className="hud">
            <HoldRing progress={hud?.progress ?? 0} tone={ringTone} glyph={debug && hud ? (hud.candidate ?? '?') : '✋'} />
            <div className="hud-text">
              {mode === 'auto' ? (
                <p>Hold each sign steady until the ring fills. Lower your hand between repeated letters.</p>
              ) : (
                <p>Form a sign, then press <b>Capture sign</b>.</p>
              )}
              {debug && hud && (
                <div className="top3">
                  {hud.top.map((t) => (
                    <div key={t.label} className="bar-row">
                      <span>{t.label}</span>
                      <div className="bar"><div style={{ width: pct(t.p) }} className={t.p >= threshold ? 'ok' : ''} /></div>
                      <span className="num">{pct(t.p)}</span>
                    </div>
                  ))}
                </div>
              )}
              {mode === 'manual' && (
                <button className="btn primary" onClick={captureManual} disabled={phase !== 'input' || camera !== 'on'}>
                  Capture sign
                </button>
              )}
            </div>
          </div>
        </section>

        <section className="card entry-card">
          <p className="eyebrow">Safe word</p>
          <SafeWordField count={stars} phase={phase} lastAction={lastAction} />
          <p className={`status ${message.tone}`} role="status" aria-live="polite">
            {message.text}
          </p>
          {unclear > 0 && phase === 'input' && (
            <p className="unclear">Unclear signs this attempt: {unclear}/{cfg?.max_unclear ?? 3}</p>
          )}

          {result && (
            <div className={`verdict ${result.result === 'GRANTED' ? 'granted' : 'denied'}`}>
              <span className="verdict-icon">{result.result === 'GRANTED' ? '✓' : '✕'}</span>
              <div>
                <p className="verdict-title">{result.result === 'GRANTED' ? 'Access granted' : 'Access denied'}</p>
                <p className="verdict-sub">
                  {result.result === 'GRANTED'
                    ? `${result.codename} · ${result.agentId} · ${new Date(result.time).toLocaleTimeString()}`
                    : result.reason}
                </p>
              </div>
            </div>
          )}

          {lockedOut && (
            <div className="verdict denied">
              <span className="verdict-icon">⛔</span>
              <div>
                <p className="verdict-title">Locked down</p>
                <p className="verdict-sub">{cfg?.max_failed_attempts ?? 3} failed attempts in a row. A supervisor must reset the door.</p>
                <button className="btn" onClick={supervisorReset}>Supervisor reset</button>
              </div>
            </div>
          )}

          <ul className="legend">
            <li><b>Letter</b> adds <span className="mono">*</span></li>
            <li><b>del</b> erases one</li>
            <li><b>space</b> submits</li>
            <li><b>nothing</b> (hand down) is ignored</li>
          </ul>
        </section>
      </div>

      <AccessLog entries={log} onClear={clearLog} />

      <footer className="foot muted small">
        {cfg?.model_name && <span>Model: {cfg.model_name}</span>}
        {cfg?.metrics?.test_accuracy != null && <span>Test accuracy {pct(cfg.metrics.test_accuracy)}</span>}
        {cfg?.metrics?.asl_hg_accuracy != null && <span>Unseen signers {pct(cfg.metrics.asl_hg_accuracy)}</span>}
        <span>Safe words stored as salted SHA-256 hashes</span>
      </footer>
    </main>
  );
}
