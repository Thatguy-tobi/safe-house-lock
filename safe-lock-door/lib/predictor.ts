// Runs the exported model. Default: ONNX in the browser (onnxruntime-web, files served from /ort).
// Fallback: the Python server in server/predict_server.py (only if model.onnx is missing).

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    ort?: any;
  }
}

export interface Predictor {
  name: string;
  /** canvas holds the img_size x img_size centre crop of the camera frame */
  predict(canvas: HTMLCanvasElement): Promise<Float32Array>;
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`could not load ${src}`));
    document.head.appendChild(s);
  });
}

/** Canvas RGBA pixels -> float32 NHWC RGB in 0..255 (the model normalises internally). */
export function canvasToTensorData(canvas: HTMLCanvasElement): Float32Array {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const out = new Float32Array(canvas.width * canvas.height * 3);
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    out[j] = data[i];
    out[j + 1] = data[i + 1];
    out[j + 2] = data[i + 2];
  }
  return out;
}

function ensureProbabilities(v: Float32Array): Float32Array {
  const sum = v.reduce((a, b) => a + b, 0);
  if (v.every((x) => x >= 0) && Math.abs(sum - 1) < 1e-2) return v;
  const max = Math.max(...v);
  const exps = v.map((x) => Math.exp(x - max));
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map((x) => x / total);
}

export async function createOnnxPredictor(modelUrl: string, imgSize: number): Promise<Predictor> {
  await loadScript('/ort/ort.wasm.min.js');
  const ort = window.ort;
  if (!ort) throw new Error('onnxruntime-web did not load');
  ort.env.wasm.wasmPaths = '/ort/';
  ort.env.wasm.numThreads = 1; // multi-threading would need cross-origin isolation headers
  const session = await ort.InferenceSession.create(modelUrl, { executionProviders: ['wasm'] });
  const input = session.inputNames[0];
  const output = session.outputNames[0];
  return {
    name: 'ONNX in browser',
    async predict(canvas) {
      const tensor = new ort.Tensor('float32', canvasToTensorData(canvas), [1, imgSize, imgSize, 3]);
      const result = await session.run({ [input]: tensor });
      return ensureProbabilities(Float32Array.from(result[output].data as Float32Array));
    },
  };
}

export async function createServerPredictor(baseUrl: string): Promise<Predictor> {
  const health = await fetch(`${baseUrl}/health`, { cache: 'no-store' });
  if (!health.ok) throw new Error('predict server not reachable');
  return {
    name: 'Python server',
    async predict(canvas) {
      const res = await fetch(`${baseUrl}/predict`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: canvas.toDataURL('image/jpeg', 0.92) }),
      });
      const json = await res.json();
      return ensureProbabilities(Float32Array.from(json.probs as number[]));
    },
  };
}

export async function modelFileExists(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    return res.ok;
  } catch {
    return false;
  }
}
