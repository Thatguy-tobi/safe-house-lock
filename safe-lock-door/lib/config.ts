// Lock configuration exported by the notebook (outputs/door_export/lock_config.json).

export interface RegistryEntry {
  agent_id: string;
  codename: string;
  safe_word_sha256: string;
}

export interface LockConfig {
  model_name: string;
  onnx_file: string;
  img_size: number;
  classes: string[];
  threshold: number;
  max_unclear: number;
  max_failed_attempts: number;
  max_word_len: number;
  hash: { algorithm: string; salt: string; format: string };
  registry: RegistryEntry[];
  metrics?: { test_accuracy?: number; asl_hg_accuracy?: number | null; own_photo_accuracy?: number | null };
  demo?: boolean;
}

export const MODEL_DIR = '/model';

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function loadConfig(): Promise<LockConfig | null> {
  try {
    const res = await fetch(`${MODEL_DIR}/lock_config.json`, { cache: 'no-store' });
    if (!res.ok) return null;
    const cfg = (await res.json()) as LockConfig;
    if (!Array.isArray(cfg.classes) || !Array.isArray(cfg.registry) || typeof cfg.threshold !== 'number') return null;
    return cfg;
  } catch {
    return null;
  }
}

const DEMO_CLASSES = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''), 'del', 'nothing', 'space'];

/** Simulator-only config so the interface can be tried before the model is exported.
 *  Same agents and salt as the notebook; hashes are computed here, so this is clearly for testing only. */
export async function makeDemoConfig(): Promise<LockConfig> {
  const salt = 'safe-house-door-v1';
  const agents: [string, string, string][] = [
    ['AG-001', 'Falcon', 'BRAVO'],
    ['AG-002', 'Nightjar', 'CIPHER'],
    ['AG-003', 'Wraith', 'DELTA'],
    ['AG-004', 'Kestrel', 'EMBER'],
    ['AG-005', 'Lynx', 'QUIET'],
  ];
  const registry = await Promise.all(
    agents.map(async ([agent_id, codename, word]) => ({
      agent_id,
      codename,
      safe_word_sha256: await sha256Hex(`${salt}:${word}`),
    })),
  );
  return {
    model_name: 'none (keyboard simulator)',
    onnx_file: 'model.onnx',
    img_size: 160,
    classes: DEMO_CLASSES,
    threshold: 0.85,
    max_unclear: 3,
    max_failed_attempts: 3,
    max_word_len: 12,
    hash: { algorithm: 'SHA-256', salt, format: '<salt>:<WORD>' },
    registry,
    demo: true,
  };
}
