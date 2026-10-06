# Safe House Door: live demo

A Next.js front end for the sign-language lock. The trained model runs **in the browser** (ONNX + onnxruntime-web), so you don't need Python or TensorFlow on this computer.

## 1. Get the model files (once)

1. Run the Colab notebook to the end. The **"Export for the door front end"** cell writes `Safe Lock/outputs/door_export/` on Google Drive.
2. Download `model.onnx` and `lock_config.json` from there.
3. Copy both files into `safe-lock-door/public/model/`.

## 2. Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000 and allow camera access. `npm install` is only needed once. It also copies the onnxruntime files into `public/ort/`, so the demo works offline.

## How to use the door

| Sign | What the door does |
|---|---|
| A letter, held steady until the ring fills | adds one `*` (the letter itself is never shown) |
| `del` | removes one `*` |
| `space` | submits: **Access granted** (agent + time logged) or **Access denied** |
| `nothing` (hand down) | ignored; also lets you enter the same letter twice in a row |
| unsure sign (below τ) | not accepted; in manual mode it counts as unclear, and 3 unclear signs deny the attempt |
| 3 failed attempts in a row | **Locked down** until *Supervisor reset* |

Settings (⚙ button):
- **Mode**: *Continuous* (hold each sign) or *Manual* (press **Capture sign** for each letter). Manual is more forgiving if recognition is shaky.
- **Hold frames**: how long a sign must be held (default 6 ≈ 0.7 s).
- **Mirror capture**: for a left-handed signer.
- **Confidence threshold τ**: starts at the value exported by the notebook. You can lower it for the demo (the chip turns amber and says "lowered for demo"); lower means fewer "sign again" prompts but misread letters get through more easily — a good point to explain in the security part of the presentation.
- **Presenter view**: shows the recognised letter and top-3 probabilities. Useful when presenting, but never on a real door.
- **Keyboard simulator**: test without the camera. A–Z = letters, Backspace = `del`, Enter = `space`, Esc = `nothing`, `1` = unclear sign.

No model yet? The start screen has a **"Try the interface with the keyboard simulator"** button.

## Tips for the live demo

- Stand in front of a plain, light wall with the light in front of you (not a window behind you).
- Keep your hand inside the gold corner brackets, about 50 cm from the camera.
- If continuous mode struggles, switch to **Manual** mode.
- Expect lower accuracy than in the notebook: the model was trained on one person in one room (see the ASL-HG results).

## Security notes (for the presentation)

- The door only knows **salted SHA-256 hashes** of the safe words, so the words never appear in the code or the config.
- The screen shows `*` only, and the log stores the word **length**, never the letters.
- Exact match only: a misread letter produces a word that is not registered, so the door stays shut.
- For a real door you would do the check on a secured controller, use a slow hash (Argon2/bcrypt) with per-agent salts, and add a liveness check and a second factor (e.g. a duress word).

## Fallback: Python server (only if the ONNX export failed)

```bash
pip install tensorflow pillow numpy
python server/predict_server.py path/to/mobilenetv2_finetuned_v2.keras
```

Keep `lock_config.json` in `public/model/` but leave out `model.onnx`. The app then sends frames to `http://localhost:8000`.

## Files

| Path | What it is |
|---|---|
| `components/DoorApp.tsx` | camera, recognition loop, settings, results |
| `components/SafeWordField.tsx` | the big masked `*` field |
| `lib/lock.ts` | the lock rules, the same as `SafeHouseLock` in the notebook |
| `lib/stabilizer.ts` | "hold steady to accept" logic for continuous mode |
| `lib/predictor.ts` | ONNX in the browser, or the Python server fallback |
| `lib/config.ts` | loads `lock_config.json`, SHA-256 hashing |
