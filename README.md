# Safe House Lock

A door lock that opens when an agent spells their safe word in American Sign Language to a camera. A small CNN reads each sign, the lock checks the word against a registry, and every attempt is logged.

Built for the TeSA AI Phase: from data exploration to a trained recognizer, a lock with real decision rules, and a browser front end that runs the model offline.

## Results

Signs read correctly, by who is signing:

| Test group | Trained on one signer | Retrained on many signers |
|---|---|---|
| Same signer, held-out frames | 98.6% | 97.2% |
| Two unseen signers (ASL-HG P9–P10) | 53.9% | 95.6% |
| Unseen hand, black background | 12.7% | 95.4% |
| My own photos (58) | 69.0% | 82.8% |

The first model looked excellent on its own test set and failed on new people. Retraining on more signers closed most of that gap. The unseen signers come from collections the retrained model partly learned from, so my own photos are the harder and fairer test.

In both experiments a CNN trained from scratch beat a fine-tuned MobileNetV2.

## How the lock behaves

- Below 85% confidence it asks for the sign again instead of guessing.
- `del` erases a letter, `space` submits the word, `nothing` (no hand) is ignored.
- Only an exact match opens the door, so a misread letter keeps it shut.
- Three failed attempts in a row lock it down until a supervisor resets it.

**Status:** a prototype, not a real security product. It has no liveness check, it struggles with cluttered backgrounds, and M/N/T are still easily confused.

## What's here

| Path | Contents |
|---|---|
| `safe_lock_technical_SUBMIT.ipynb` | Main notebook with outputs: exploration, models, evaluation, lock, scenarios |
| `safe_lock_simple_RESULTS.ipynb` | The same work explained in plain English |
| `safe_lock_combined_RESULTS.ipynb` | Follow-up experiment with outputs: training on many signers |
| `safe_lock_technical.ipynb`, `safe_lock_simple.ipynb`, `safe_lock_combined.ipynb` | The same notebooks without outputs |
| `safe-lock-door/` | Next.js front end running the model in the browser (ONNX) |
| `sign_reference/` | Two example images per sign |
| `Safe House Lock - Presentation*.pptx` | Slides, before and after the follow-up experiment |

## Run it

The notebooks run on Google Colab with a T4 GPU; each one lists the files it expects on Drive. For the front end, see [safe-lock-door/README.md](safe-lock-door/README.md). Trained models and datasets are not in this repository, but the front end has a keyboard simulator that works without a model.

## Data

- [ASL Alphabet](https://www.kaggle.com/datasets/grassknoted/asl-alphabet) (Kaggle), also the source of the images in `sign_reference/`
- ASL-HG American Sign Language Hand Gesture dataset, for testing on ten other signers
- Further public Kaggle sign datasets, de-duplicated, for the follow-up experiment
