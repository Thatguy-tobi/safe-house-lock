// Copies the onnxruntime-web browser files into public/ort so the app works fully offline.
import { cpSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const src = join(process.cwd(), 'node_modules', 'onnxruntime-web', 'dist');
const dst = join(process.cwd(), 'public', 'ort');
if (!existsSync(src)) {
  console.log('[copy-ort] onnxruntime-web not installed yet - skipping');
  process.exit(0);
}
mkdirSync(dst, { recursive: true });
const files = readdirSync(src).filter((f) => /^ort(\.wasm)?\.min\.js$|^ort-wasm.*\.(wasm|mjs)$/.test(f));
for (const f of files) cpSync(join(src, f), join(dst, f));
console.log(`[copy-ort] copied ${files.length} files to public/ort: ${files.join(', ')}`);
