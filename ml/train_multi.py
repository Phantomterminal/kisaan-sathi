"""Kisaan Sathi leaf-disease model, v2: PlantVillage + Indian field crops.

Adds rice, sugarcane, cotton, soybean, groundnut, mango and chilli datasets (Hugging Face, mostly
Project-AgML) to PlantVillage's 38 classes, merging matching disease names. Same method as train.py:
frozen MobileNetV3-Large features (plain + augmented pass) and a trained classifier head, exported
to ONNX for the browser.

Splits: PlantVillage keeps its own train/test split; the new datasets have no split, so each is
shuffled once (seed 7) into 75% train / 10% validation / 15% test. The best epoch is picked on
validation; the test set is scored once at the end. Classes are weighted so small datasets count.

Usage (needs train.py next to it and the PlantVillage parquet folder):
  python train_multi.py --plantvillage pv --cache extra --out out
"""
import argparse
import glob
import json
import os
import urllib.request

import numpy as np
import pyarrow.parquet as pq
import torch
import torch.nn as nn
from torchvision.models import MobileNet_V3_Large_Weights, mobilenet_v3_large

from train import DEVICE, SIZE, Normalised, class_names, extract

# dataset id -> (parquet folder prefix, {source label: our class name or None to drop})
SOURCES = {
    "Project-AgML/rice_leaf_disease_classification_india": ("data/", {
        "Bacterialblight": "Rice___Bacterial_leaf_blight", "Blast": "Rice___Blast", "Brownspot": "Rice___Brown_spot", "Tungro": "Rice___Tungro"}),
    "Project-AgML/rice_leaf_disease_classification": ("data/", {
        "Bacterial_Leaf_Blight": "Rice___Bacterial_leaf_blight", "Brown_Spot": "Rice___Brown_spot", "Healthy_Rice_Leaf": "Rice___healthy",
        "Leaf_Blast": "Rice___Blast", "Leaf_Scald": "Rice___Leaf_scald", "Sheath_Blight": "Rice___Sheath_blight"}),
    "Project-AgML/sugarcane_leaf_disease_classification": ("data/", {
        "Banded Chlorosis": "Sugarcane___Banded_chlorosis", "Brown Spot": "Sugarcane___Brown_spot", "BrownRust": "Sugarcane___Brown_rust",
        "Dried": None, "Grassy shoot": "Sugarcane___Grassy_shoot", "Healthy": "Sugarcane___healthy", "Pokkah Boeng": "Sugarcane___Pokkah_boeng",
        "Sett Rot": "Sugarcane___Sett_rot", "Smut": "Sugarcane___Smut", "Viral Disease": "Sugarcane___Viral_disease", "Yellow Leaf": "Sugarcane___Yellow_leaf"}),
    "Project-AgML/cotton_leaf_disease_classification": ("raw/", {
        "Alternaria_Leaf": "Cotton___Alternaria_leaf_spot", "Bacterial_Blight": "Cotton___Bacterial_blight", "Fusarium_Wilt": "Cotton___Fusarium_wilt",
        "Healthy_Leaf": "Cotton___healthy", "Verticillium_Wilt": "Cotton___Verticillium_wilt"}),
    "Project-AgML/soybean_leaf_disease_classification": ("data/", {
        "Bacterial leaf Blight": "Soybean___Bacterial_blight", "Dry_leaf": None, "Healthy": "Soybean___healthy", "Root_images": None,
        "Septoria_Brown_Spot": "Soybean___Septoria_brown_spot", "Vein Necrosis": "Soybean___Vein_necrosis"}),
    "Project-AgML/groundnut_leaf_disease_classification": ("data/", {
        "ALTERNARIA LEAF SPOT": "Groundnut___Alternaria_leaf_spot", "HEALTHY": "Groundnut___healthy", "LEAF SPOT": "Groundnut___Leaf_spot",
        "ROSETTE": "Groundnut___Rosette", "RUST": "Groundnut___Rust"}),
    "Project-AgML/mango_leaf_disease_classification": ("data/", {
        "Anthracnose": "Mango___Anthracnose", "Bacterial_Canker": "Mango___Bacterial_canker", "Cutting_Weevil": "Mango___Cutting_weevil",
        "Die_Back": "Mango___Die_back", "Gall_Midge": "Mango___Gall_midge", "Healthy": "Mango___healthy", "Powdery_Mildew": "Mango___Powdery_mildew",
        "Sooty_Mold": "Mango___Sooty_mould"}),
    # Paddy Doctor: real field photos from Tamil Nadu.
    "Project-AgML/paddy_disease_classification": ("data/", {
        "bacterial_leaf_blight": "Rice___Bacterial_leaf_blight", "bacterial_leaf_streak": "Rice___Bacterial_leaf_streak",
        "bacterial_panicle_blight": "Rice___Bacterial_panicle_blight", "blast": "Rice___Blast", "brown_spot": "Rice___Brown_spot",
        "dead_heart": "Rice___Dead_heart", "downy_mildew": "Rice___Downy_mildew", "hispa": "Rice___Hispa", "normal": "Rice___healthy", "tungro": "Rice___Tungro"}),
    # Soybean leaves from Maharashtra.
    "Project-AgML/MH_SoyaHealthVision_disease_classification_leaf": ("data/", {
        "Caterpillar_Semilooper_Pest": "Soybean___Semilooper_caterpillar", "Frog_Leaf_Eye": "Soybean___Frogeye_leaf_spot", "Healthy": "Soybean___healthy",
        "Mosaic": "Soybean___Mosaic", "Rust": "Soybean___Rust", "Spectoria_Brown_Spot": "Soybean___Septoria_brown_spot"}),
    # PlantDoc: field photos of PlantVillage's crops, merged into the same classes so they learn real-world conditions.
    "Project-AgML/plant_doc_classification": ("data/", {
        "Apple Scab Leaf": "Apple___Apple_scab", "Apple leaf": "Apple___healthy", "Apple rust leaf": "Apple___Cedar_apple_rust",
        "Bell_pepper leaf": "Pepper,_bell___healthy", "Bell_pepper leaf spot": "Pepper,_bell___Bacterial_spot", "Blueberry leaf": "Blueberry___healthy",
        "Cherry leaf": "Cherry_(including_sour)___healthy", "Corn Gray leaf spot": "Corn_(maize)___Cercospora_leaf_spot Gray_leaf_spot",
        "Corn leaf blight": "Corn_(maize)___Northern_Leaf_Blight", "Corn rust leaf": "Corn_(maize)___Common_rust_", "Peach leaf": "Peach___healthy",
        "Potato leaf early blight": "Potato___Early_blight", "Potato leaf late blight": "Potato___Late_blight", "Raspberry leaf": "Raspberry___healthy",
        "Soyabean leaf": "Soybean___healthy", "Squash Powdery mildew leaf": "Squash___Powdery_mildew", "Strawberry leaf": "Strawberry___healthy",
        "Tomato Early blight leaf": "Tomato___Early_blight", "Tomato Septoria leaf spot": "Tomato___Septoria_leaf_spot", "Tomato leaf": "Tomato___healthy",
        "Tomato leaf bacterial spot": "Tomato___Bacterial_spot", "Tomato leaf late blight": "Tomato___Late_blight",
        "Tomato leaf mosaic virus": "Tomato___Tomato_mosaic_virus", "Tomato leaf yellow virus": "Tomato___Tomato_Yellow_Leaf_Curl_Virus",
        "Tomato mold leaf": "Tomato___Leaf_Mold", "Tomato two spotted spider mites leaf": "Tomato___Spider_mites Two-spotted_spider_mite",
        "grape leaf": "Grape___healthy", "grape leaf black rot": "Grape___Black_rot"}),
    "WaruniSHA/chilli-diseases": ("data/", {
        "Anthracnose": "Chilli___Anthracnose", "Cercospora leaf spot Cercospora capsicib  (frog -eye)": "Chilli___Cercospora_leaf_spot",
        "Chilli Leaf Curl Disease": "Chilli___Leaf_curl", "Powdery mildew - Leveillula taurica": "Chilli___Powdery_mildew", "good": "Chilli___healthy"}),
}


def download(dataset: str, prefix: str, folder: str):
    """Downloads a dataset's parquet files (once) and returns their local paths."""
    os.makedirs(folder, exist_ok=True)
    tree = json.load(urllib.request.urlopen(f"https://huggingface.co/api/datasets/{dataset}/tree/main?recursive=true"))
    paths = []
    for item in tree:
        if item["type"] == "file" and item["path"].startswith(prefix) and item["path"].endswith(".parquet"):
            local = os.path.join(folder, dataset.replace("/", "__") + "__" + item["path"].replace("/", "__"))
            if not os.path.exists(local):
                urllib.request.urlretrieve(f"https://huggingface.co/datasets/{dataset}/resolve/main/{item['path']}", local)
            paths.append(local)
    return sorted(paths)


def label_names(paths: list):
    """(label column, class names, labels stored as text?). Uses the Hugging Face class list when the file has one;
    otherwise the labels are read as text from the first non-image column."""
    schema = pq.ParquetFile(paths[0]).schema_arrow
    info = json.loads((schema.metadata or {}).get(b"huggingface", b"{}"))
    features = info.get("info", {}).get("features", {})
    column = next((name for name, spec in features.items() if spec.get("_type") == "ClassLabel"), None)
    if column:
        return column, features[column]["names"], False
    column = next(name for name in schema.names if name != "image")
    values = set()
    for path in paths:
        values.update(str(value) for value in pq.read_table(path, columns=[column]).column(column).to_pylist())
    return column, sorted(values), True


def link_split(folder: str, files: list):
    """Exposes a dataset's files as <folder>/train-*.parquet so train.extract() can read them."""
    os.makedirs(folder, exist_ok=True)
    for index, path in enumerate(files):
        target = os.path.join(folder, f"train-{index:05d}.parquet")
        if not os.path.exists(target):
            os.symlink(os.path.abspath(path), target)
    return folder


def read_labels(folder: str, column: str):
    labels = []
    for path in sorted(glob.glob(os.path.join(folder, "train-*.parquet"))):
        labels.extend(pq.read_table(path, columns=[column]).column(column).to_pylist())
    return np.array(labels)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--plantvillage", default="pv")
    parser.add_argument("--cache", default="extra")
    parser.add_argument("--out", default="out")
    parser.add_argument("--epochs", type=int, default=30)
    args = parser.parse_args()
    torch.manual_seed(7)
    rng = np.random.default_rng(7)

    net = mobilenet_v3_large(weights=MobileNet_V3_Large_Weights.IMAGENET1K_V2).eval()
    backbone = Normalised(nn.Sequential(net.features, net.avgpool, nn.Flatten())).eval().to(DEVICE)
    print(f"Running on {DEVICE}", flush=True)

    # PlantVillage features from train.py's cache (plain train, augmented train, test).
    pv = np.load(os.path.join(args.plantvillage, "features.npz"))
    classes = list(class_names(args.plantvillage))
    half = len(pv["train_x"]) // 2
    held = rng.permutation(half)[: half // 10]
    is_val = np.zeros(len(pv["train_x"]), dtype=bool)
    is_val[held] = True
    is_val[held + half] = True
    parts = {"train": [(pv["train_x"][~is_val], pv["train_y"][~is_val])], "val": [(pv["train_x"][held], pv["train_y"][held])], "test": [(pv["test_x"], pv["test_y"])]}
    sources = {"PlantVillage": len(pv["train_y"]) // 2 + len(pv["test_y"])}

    for dataset, (prefix, mapping) in SOURCES.items():
      try:
        cache = os.path.join(args.cache, dataset.replace("/", "__") + ".npz")
        files = download(dataset, prefix, os.path.join(args.cache, "parquet"))
        column, names, text_labels = label_names(files)
        unknown = [name for name in names if name not in mapping]
        if unknown:
            raise ValueError(f"labels missing from SOURCES: {unknown}")
        if os.path.exists(cache):
            saved = np.load(cache)
            x1, x2, raw = saved["x1"], saved["x2"], saved["y"]
        else:
            folder = link_split(os.path.join(args.cache, "split", dataset.replace("/", "__")), files)
            # train.extract reads columns "image" and "label"; these datasets name the label column differently.
            import train
            original = train.read_split
            def read(folder_, split_, column_=column, names_=names, text_=text_labels):
                for path in sorted(glob.glob(os.path.join(folder_, f"{split_}-*.parquet"))):
                    table = pq.read_table(path, columns=["image", column_]).to_pydict()
                    for image, label in zip(table["image"], table[column_]):
                        yield image["bytes"], (names_.index(str(label)) if text_ else label)
            train.read_split = read
            x1, raw = extract(backbone, folder, "train", False)
            x2, _ = extract(backbone, folder, "train", True)
            train.read_split = original
            np.savez(cache, x1=x1, x2=x2, y=raw)
        keep, ours = [], []
        for index, label in enumerate(raw):
            target = mapping.get(names[label], "?")
            if target == "?":
                raise SystemExit(f"{dataset}: no mapping for label {names[label]!r}")
            if target:
                if target not in classes:
                    classes.append(target)
                keep.append(index)
                ours.append(classes.index(target))
        keep, ours = np.array(keep), np.array(ours)
        order = rng.permutation(len(keep))
        n_val, n_test = len(keep) // 10, (len(keep) * 15) // 100
        val, test, trn = order[:n_val], order[n_val:n_val + n_test], order[n_val + n_test:]
        parts["train"].append((np.concatenate([x1[keep[trn]], x2[keep[trn]]]), np.concatenate([ours[trn], ours[trn]])))
        parts["val"].append((x1[keep[val]], ours[val]))
        parts["test"].append((x1[keep[test]], ours[test]))
        sources[dataset] = len(keep)
        print(f"{dataset}: {len(keep)} photos, {len(set(ours.tolist()))} classes", flush=True)
      except Exception as problem:
        # One broken dataset must not cost the whole run; it is reported and left out.
        print(f"SKIPPED {dataset}: {problem}", flush=True)

    join = lambda name: (np.concatenate([x for x, _ in parts[name]]), np.concatenate([y for _, y in parts[name]]))
    (train_x, train_y), (val_x, val_y), (test_x, test_y) = join("train"), join("val"), join("test")
    print(f"{len(classes)} classes · train {len(train_y)} · val {len(val_y)} · test {len(test_y)}", flush=True)

    # Weight classes by 1/sqrt(count) so a 300-photo crop isn't drowned by 5,000-photo PlantVillage classes.
    counts = np.bincount(train_y, minlength=len(classes)).astype(np.float64)
    weights = torch.tensor(1.0 / np.sqrt(np.maximum(counts, 1)), dtype=torch.float32)
    weights = weights / weights.mean()

    head = nn.Sequential(nn.Linear(960, 1280), nn.Hardswish(), nn.Dropout(0.3), nn.Linear(1280, len(classes)))
    head[0].load_state_dict(net.classifier[0].state_dict())
    head = head.to(DEVICE)
    optimiser = torch.optim.AdamW(head.parameters(), lr=1e-3, weight_decay=1e-4)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimiser, args.epochs)
    loss_fn = nn.CrossEntropyLoss(weight=weights.to(DEVICE), label_smoothing=0.1)
    tx, ty = torch.from_numpy(train_x).to(DEVICE), torch.from_numpy(train_y).long().to(DEVICE)
    vx, vy = torch.from_numpy(val_x).to(DEVICE), torch.from_numpy(val_y).long().to(DEVICE)

    best, best_state = 0.0, None
    for epoch in range(args.epochs):
        head.train()
        order = torch.randperm(len(tx), device=DEVICE)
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
    head = head.cpu().eval()
    with torch.no_grad():
        predicted = head(torch.from_numpy(test_x)).argmax(1).numpy()
    test_accuracy = float((predicted == test_y).mean())
    per_class = {classes[c]: round(float((predicted[test_y == c] == c).mean()) * 100, 1) for c in range(len(classes)) if (test_y == c).any()}
    pv_mask = np.isin(test_y, np.arange(38))
    pv_accuracy = float((predicted[pv_mask] == test_y[pv_mask]).mean())
    new_accuracy = float((predicted[~pv_mask] == test_y[~pv_mask]).mean())

    model = nn.Sequential(backbone.cpu(), head, nn.Softmax(dim=1)).eval()
    os.makedirs(args.out, exist_ok=True)
    onnx_path = os.path.join(args.out, "leaf-disease.onnx")
    torch.onnx.export(model, torch.rand(1, 3, SIZE, SIZE), onnx_path, input_names=["image"], output_names=["probabilities"],
                      dynamic_axes={"image": {0: "batch"}, "probabilities": {0: "batch"}}, opset_version=17, dynamo=False)
    with open(os.path.join(args.out, "leaf-disease.json"), "w") as file:
        json.dump({"classes": classes, "inputSize": SIZE, "testAccuracy": round(test_accuracy * 100, 2), "validationAccuracy": round(best * 100, 2),
                   "plantVillageTestAccuracy": round(pv_accuracy * 100, 2), "fieldCropsTestAccuracy": round(new_accuracy * 100, 2),
                   "perClassAccuracy": per_class, "sources": sources,
                   "trainedOn": "PlantVillage + Indian field-crop datasets (Hugging Face), MobileNetV3-Large transfer learning"}, file, indent=1)
    print(f"Validation {best * 100:.2f}% · test {test_accuracy * 100:.2f}% (PlantVillage {pv_accuracy * 100:.2f}%, new crops {new_accuracy * 100:.2f}%) -> {onnx_path}", flush=True)


if __name__ == "__main__":
    main()
