# Kisaan Sathi leaf-disease model

Our own image model behind Crop Scan's first, offline step.

## Current model (v2, 12 Oct 2026) — trained with `ml/train_multi.py` on a free Colab T4 GPU
- **80 classes**: PlantVillage's 38 + rice (11), sugarcane (10), cotton (5), soybean (+8), mango (8), with PlantDoc field photos merged in.
- **Held-out test 95.9%** (validation 94.9%): PlantVillage crops 97.3%, new Indian crops 92.8%
  (rice 93.8%, cotton 94.4%, sugarcane 89.5%, mango 100%, soybean 81% — frogeye leaf spot weakest at 47%).
- ~95,000 photos from 10 datasets (see `ml/DATASETS.md`). Groundnut and chilli were skipped (label formats differ) — still on the cloud AI.
- The app reads the class list from `public/models/leaf-disease.json`, so retraining needs no code change.

## Weed-ID model (12 Oct 2026) — `ml/train_weeds.py`, separate file `public/models/weed-id.*`
- **26 weeds**, 22,773 photos: MH Weed16 (Maharashtra, 16 weeds) + rice-field weeds (11). **Held-out test 91.1%** (validation 91.6%).
- Parthenium/गाजर घास 96.7%, Cyperus rotundus/मोथा 85.1%; weakest: Euphorbia hypericifolia 65%, Chenopodium/बथुआ 66%.
- Weed ID mode uses it first; herbicide advice comes from the field-guide entry for the farmer's crop and the weed type
  (broadleaf / grass / sedge), with dedicated advice for Parthenium and Cyperus. Unsure (<70%) → cloud AI.
- Gaps: Phalaris minor (gulli danda) and other wheat weeds — no public dataset found.

## v1 (PlantVillage only)
- **Data:** PlantVillage — 54,305 leaf photos in 38 classes (14 crops: tomato, potato, maize, grape, apple, capsicum, …; healthy + disease).
  Downloaded from Hugging Face (`BrandonFors/Plant-Diseases-PlantVillage-Dataset`, 43,456 train / 10,849 test).
- **Method:** transfer learning. MobileNetV3-Large pretrained on ImageNet is kept frozen and turns each photo into a
  960-number feature vector; we train only the classifier head (960 → 1280 → 38). Training photos are used twice —
  once plain, once with random crops, flips, rotation and colour changes — so the model copes with field-like photos.
- **Output:** `public/models/leaf-disease.onnx` (~17 MB) + `leaf-disease.json` (class names, test accuracy, per-class accuracy).
  The app runs it in the browser with onnxruntime-web (`src/lib/leaf-model.ts`) — no internet, no API quota.

## How the app uses it (`src/lib/vision.ts`)
1. Only in disease mode, only for crops the model can actually diagnose, and only if the photo contains leaf tissue.
2. If the farmer picked the crop, only that crop's classes compete. Confidence is the model's raw probability, so a
   disease it never learned stays "uncertain" instead of being forced into a wrong class.
3. Confident (≥70%, or ≥85% on auto-detect) → answer with treatment from the field guide (`src/lib/treatments.ts`).
   Otherwise → AI vision → Pl@ntNet → colour screening, as before.

## Honest limits
- PlantVillage photos are single leaves on plain backgrounds; real field photos are harder, so field accuracy is lower than the test score.
- Wheat, paddy, soybean diseases, cotton, pulses are **not** in PlantVillage — those scans go to the AI path.
- Next step: add field datasets (PlantDoc, Indian crop datasets) and fine-tune the last backbone blocks.

## Re-train
```bash
pip install torch torchvision pyarrow pillow onnx onnxscript
python ml/train.py --data <folder with train-*.parquet / test-*.parquet> --out public/models
```
CPU: ~1 hour (8 cores). Free Google Colab T4 GPU: what we used.
