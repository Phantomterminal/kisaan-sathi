"""Kisaan Sathi leaf-disease model: transfer learning on PlantVillage.

Pipeline (CPU-friendly, ~30 min on an 8-core laptop):
  1. Load PlantVillage (38 classes, 43k train / 10.8k test leaf photos) from parquet.
  2. Run every photo once through MobileNetV3-Large (ImageNet weights, frozen) and keep the
     960-number "feature vector" it produces. Training photos get a second pass with random
     crops / flips / colour changes so the model sees field-like variation.
  3. Train only the classifier head (960 -> 1280 -> 38) on those vectors: fast, and it can't
     overfit the backbone.
  4. Export backbone + head + input normalisation as one ONNX file the app runs in the browser
     (onnxruntime-web), so Crop Scan works offline.

Usage:
  python ml/train.py --data <folder with train-*.parquet / test-*.parquet> --out public/models
"""
import argparse
import glob
import io
import json
import os
import time
from multiprocessing import Pool

import numpy as np
import pyarrow.parquet as pq
import torch
import torch.nn as nn
from PIL import Image
from torchvision import transforms
from torchvision.models import MobileNet_V3_Large_Weights, mobilenet_v3_large

SIZE = 224
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")
MEAN, STD = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]

plain = transforms.Compose([transforms.Resize(256), transforms.CenterCrop(SIZE), transforms.ToTensor()])
augmented = transforms.Compose([
    transforms.RandomResizedCrop(SIZE, scale=(0.55, 1.0)),
    transforms.RandomHorizontalFlip(),
    transforms.RandomVerticalFlip(),
    transforms.RandomRotation(20),
    transforms.ColorJitter(brightness=0.35, contrast=0.35, saturation=0.3, hue=0.04),
    transforms.ToTensor(),
])


class Normalised(nn.Module):
    """Takes RGB in 0..1 (what the browser produces) and applies ImageNet normalisation inside the model."""

    def __init__(self, body: nn.Module):
        super().__init__()
        self.body = body
        self.register_buffer("mean", torch.tensor(MEAN).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor(STD).view(1, 3, 1, 1))

    def forward(self, x):
        return self.body((x - self.mean) / self.std)


def read_split(folder: str, split: str):
    """Yields (image bytes, label) from every parquet file of a split, a row group at a time (low memory)."""
    for path in sorted(glob.glob(os.path.join(folder, f"{split}-*.parquet"))):
        file = pq.ParquetFile(path)
        for group in range(file.num_row_groups):
            table = file.read_row_group(group, columns=["image", "label"]).to_pydict()
            for image, label in zip(table["image"], table["label"]):
                yield image["bytes"], label


def class_names(folder: str):
    meta = pq.ParquetFile(sorted(glob.glob(os.path.join(folder, "train-*.parquet")))[0]).schema_arrow.metadata or {}
    info = json.loads(meta.get(b"huggingface", b"{}"))
    return info["info"]["features"]["label"]["names"]


def decode(job):
    """Runs in a worker process: JPEG bytes -> preprocessed tensor (decoding is the slow part on CPU)."""
    data, label, augment = job
    image = Image.open(io.BytesIO(data)).convert("RGB")
    return (augmented if augment else plain)(image).numpy(), label


@torch.no_grad()
def extract(backbone, folder, split, augment, batch=64, limit=None, workers=None):
    """Feature vectors for every photo in a split. On CPU, photos are decoded in worker processes; on a GPU the
    main process decodes (forking after CUDA starts can deadlock, and 256 px JPEGs decode fast anyway)."""
    if workers is None:
        workers = 0 if DEVICE.type == "cuda" else max(1, min(3, (os.cpu_count() or 2) - 1))
    features, labels, images = [], [], []
    started = time.time()
    jobs = ((data, label, augment) for count, (data, label) in enumerate(read_split(folder, split)) if not limit or count < limit)
    pool = Pool(workers) if workers else None
    try:
        for count, (tensor, label) in enumerate(pool.imap(decode, jobs, chunksize=16) if pool else map(decode, jobs), 1):
            images.append(torch.from_numpy(tensor))
            labels.append(label)
            if len(images) == batch:
                features.append(backbone(torch.stack(images).to(DEVICE)).cpu().numpy())
                images = []
            if count % 2048 == 0:
                print(f"  {split}{' (augmented)' if augment else ''}: {count} photos, {count / (time.time() - started):.0f}/s", flush=True)
    finally:
        if pool:
            pool.close()
    if images:
        features.append(backbone(torch.stack(images).to(DEVICE)).cpu().numpy())
    return np.concatenate(features), np.array(labels)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", required=True)
    parser.add_argument("--out", default="public/models")
    parser.add_argument("--epochs", type=int, default=25)
    parser.add_argument("--limit", type=int, default=None, help="photos per split, for a quick trial run")
    args = parser.parse_args()
    # Leave cores for the 3 decoding workers.
    torch.set_num_threads(max(2, (os.cpu_count() or 4) - 3))
    torch.manual_seed(7)

    names = class_names(args.data)
    print(f"{len(names)} classes")
    net = mobilenet_v3_large(weights=MobileNet_V3_Large_Weights.IMAGENET1K_V2).eval()
    backbone = Normalised(nn.Sequential(net.features, net.avgpool, nn.Flatten())).eval().to(DEVICE)
    print(f"Running on {DEVICE}")

    cache = os.path.join(args.data, "features.npz")
    if os.path.exists(cache) and not args.limit:
        saved = np.load(cache)
        train_x, train_y, test_x, test_y = saved["train_x"], saved["train_y"], saved["test_x"], saved["test_y"]
        print("Loaded cached features")
    else:
        print("Extracting features (plain + augmented train, plain test)...")
        x1, y1 = extract(backbone, args.data, "train", False, limit=args.limit)
        x2, y2 = extract(backbone, args.data, "train", True, limit=args.limit)
        test_x, test_y = extract(backbone, args.data, "test", False, limit=args.limit)
        train_x, train_y = np.concatenate([x1, x2]), np.concatenate([y1, y2])
        if not args.limit:
            np.savez(cache, train_x=train_x, train_y=train_y, test_x=test_x, test_y=test_y)

    # Head shaped like MobileNetV3's own classifier; its first layer starts from the ImageNet weights.
    head = nn.Sequential(nn.Linear(960, 1280), nn.Hardswish(), nn.Dropout(0.3), nn.Linear(1280, len(names)))
    head[0].load_state_dict(net.classifier[0].state_dict())
    optimiser = torch.optim.AdamW(head.parameters(), lr=1e-3, weight_decay=1e-4)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimiser, args.epochs)
    loss_fn = nn.CrossEntropyLoss(label_smoothing=0.1)
    # Hold out 10% of the training photos (both their plain and augmented copies) as a validation set for picking
    # the best epoch, so the test set is touched exactly once, for the final score.
    half = len(train_x) // 2
    held = np.random.default_rng(7).permutation(half)[: half // 10]
    is_val = np.zeros(len(train_x), dtype=bool)
    is_val[held] = True
    is_val[held + half] = True
    tx, ty = torch.from_numpy(train_x[~is_val]), torch.from_numpy(train_y[~is_val]).long()
    vx, vy = torch.from_numpy(train_x[held]), torch.from_numpy(train_y[held]).long()
    ex, ey = torch.from_numpy(test_x), torch.from_numpy(test_y).long()

    best, best_state = 0.0, None
    for epoch in range(args.epochs):
        head.train()
        order = torch.randperm(len(tx))
        for start in range(0, len(tx), 256):
            batch = order[start:start + 256]
            optimiser.zero_grad()
            loss = loss_fn(head(tx[batch]), ty[batch])
            loss.backward()
            optimiser.step()
        schedule.step()
        head.eval()
        with torch.no_grad():
            accuracy = (head(vx).argmax(1) == vy).float().mean().item()
        print(f"epoch {epoch + 1:2d}  loss {loss.item():.3f}  validation accuracy {accuracy * 100:.2f}%", flush=True)
        if accuracy > best:
            best, best_state = accuracy, {k: v.clone() for k, v in head.state_dict().items()}

    head.load_state_dict(best_state)
    head.eval()
    with torch.no_grad():
        predicted = head(ex).argmax(1).numpy()
    test_accuracy = float((predicted == test_y).mean())
    per_class = {names[c]: round(float((predicted[test_y == c] == c).mean()) * 100, 1) for c in range(len(names)) if (test_y == c).any()}

    model = nn.Sequential(backbone.cpu(), head, nn.Softmax(dim=1)).eval()
    os.makedirs(args.out, exist_ok=True)
    onnx_path = os.path.join(args.out, "leaf-disease.onnx")
    torch.onnx.export(model, torch.rand(1, 3, SIZE, SIZE), onnx_path, input_names=["image"], output_names=["probabilities"],
                      dynamic_axes={"image": {0: "batch"}, "probabilities": {0: "batch"}}, opset_version=17, dynamo=False)
    with open(os.path.join(args.out, "leaf-disease.json"), "w") as file:
        json.dump({"classes": names, "inputSize": SIZE, "testAccuracy": round(test_accuracy * 100, 2), "validationAccuracy": round(best * 100, 2), "perClassAccuracy": per_class,
                   "trainedOn": "PlantVillage (43,456 train / 10,849 test photos), MobileNetV3-Large transfer learning"}, file, indent=1)
    print(f"Validation {best * 100:.2f}%, held-out test {test_accuracy * 100:.2f}% -> {onnx_path} ({os.path.getsize(onnx_path) / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
