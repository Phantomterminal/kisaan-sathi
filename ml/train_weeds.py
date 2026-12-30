"""Kisaan Sathi weed-identification model (separate from the leaf-disease model).

Same method as train.py / train_multi.py: frozen MobileNetV3-Large features (plain + augmented pass) and a
trained classifier head, exported to ONNX for the browser. Datasets (Hugging Face, Project-AgML):
  - MH_Weed16: 19,141 photos of 16 weeds from Maharashtra (Parthenium, Cyperus rotundus, Chenopodium, Cynodon…)
  - rice_field_weed_classification: 3,632 photos of 11 rice-field weeds
Labels are matched loosely (letters only, lower case) because the source names have odd spacing.
Each dataset is shuffled once (seed 7) into 75% train / 10% validation / 15% test.

Usage (train.py and train_multi.py next to it):
  python train_weeds.py --cache weeds --out out_weeds
"""
import argparse
import os
import re

import numpy as np
import torch
import torch.nn as nn
from torchvision.models import MobileNet_V3_Large_Weights, mobilenet_v3_large

import train
from train import DEVICE, SIZE, Normalised, extract
from train_multi import download, label_names, link_split

key = lambda text: re.sub(r"[^a-z]", "", text.lower())

# dataset -> (parquet prefix, {loose source label: our class name})
SOURCES = {
    "Project-AgML/MH_Weed16_weed_variety_classification": ("data/", {
        key("Asian_Pigeonwings_(Clitoria Ternatea)"): "Clitoria_ternatea",
        key("Bilayat_(Mexicana_Argemone)"): "Argemone_mexicana",
        key("Choti_dudhi_(Euphorbia_hirta)"): "Euphorbia_hirta",
        key("Digitaria_SP_(Digitaria Sanguinalis)"): "Digitaria_sanguinalis",
        key("Dwarf_cassia_(Chamaecrista pumila)"): "Chamaecrista_pumila",
        key("Gajar_gavat_(Parthenium hysterophorus)"): "Parthenium_hysterophorus",
        key("Graceful_Sandmart_(Euphorbia hypericifolia)"): "Euphorbia_hypericifolia",
        key("Harali_(Cynodon_dactylon)"): "Cynodon_dactylon",
        key("Kena_(Commplina_benghalensio)"): "Commelina_benghalensis",
        key("Lamber_Quarter_plant(Chenopodium)"): "Chenopodium_album",
        key("Lavhala_(Cyperus_Rotundus)"): "Cyperus_rotundus",
        key("Little_Mallow(Malva parviflora)"): "Malva_parviflora",
        key("Moti_dudhi(Euphorbia_geneculata_L)"): "Euphorbia_geniculata",
        key("Obscure_morning_glory(Ipomoea obscura)"): "Ipomoea_obscura",
        key("Punarnava_(Boerhaavia diffusa)"): "Boerhavia_diffusa",
        key("Sicklepod_(Senna obtusifolia)"): "Senna_obtusifolia",
    }),
    "Project-AgML/rice_field_weed_classification": ("data/", {
        key("Alternanthera philoxeroide"): "Alternanthera_philoxeroides",
        key("Centella asiatica"): "Centella_asiatica",
        key("Commelina benghalensis"): "Commelina_benghalensis",
        key("Cyperus ochraceus"): "Cyperus_ochraceus",
        key("Fimbristylis littoralis"): "Fimbristylis_littoralis",
        key("Ipomoea aquatic"): "Ipomoea_aquatica",
        key("Marsilea minuta"): "Marsilea_minuta",
        key("Panicum repens"): "Panicum_repens",
        key("Paspalum scrobiculatum"): "Paspalum_scrobiculatum",
        key("Pteris vittata"): "Pteris_vittata",
        key("Synedrella nodiflora"): "Synedrella_nodiflora",
    }),
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", default="weeds")
    parser.add_argument("--out", default="out_weeds")
    parser.add_argument("--epochs", type=int, default=30)
    args = parser.parse_args()
    torch.manual_seed(7)
    rng = np.random.default_rng(7)
    net = mobilenet_v3_large(weights=MobileNet_V3_Large_Weights.IMAGENET1K_V2).eval()
    backbone = Normalised(nn.Sequential(net.features, net.avgpool, nn.Flatten())).eval().to(DEVICE)
    print(f"Running on {DEVICE}", flush=True)

    classes, parts, sources = [], {"train": [], "val": [], "test": []}, {}
    for dataset, (prefix, mapping) in SOURCES.items():
        files = download(dataset, prefix, os.path.join(args.cache, "parquet"))
        column, names, text_labels = label_names(files)
        targets = [mapping.get(key(name)) for name in names]
        missing = [name for name, target in zip(names, targets) if target is None]
        if missing:
            raise SystemExit(f"{dataset}: no mapping for {missing}")
        cache = os.path.join(args.cache, dataset.replace("/", "__") + ".npz")
        if os.path.exists(cache):
            saved = np.load(cache)
            x1, x2, raw = saved["x1"], saved["x2"], saved["y"]
        else:
            import glob
            import pyarrow.parquet as pq
            folder = link_split(os.path.join(args.cache, "split", dataset.replace("/", "__")), files)
            def read(folder_, split_, column_=column, names_=names, text_=text_labels):
                for path in sorted(glob.glob(os.path.join(folder_, f"{split_}-*.parquet"))):
                    table = pq.read_table(path, columns=["image", column_]).to_pydict()
                    for image, label in zip(table["image"], table[column_]):
                        yield image["bytes"], (names_.index(str(label)) if text_ else label)
            original, train.read_split = train.read_split, read
            x1, raw = extract(backbone, folder, "train", False)
            x2, _ = extract(backbone, folder, "train", True)
            train.read_split = original
            np.savez(cache, x1=x1, x2=x2, y=raw)
        ours = []
        for label in raw:
            target = targets[label]
            if target not in classes:
                classes.append(target)
            ours.append(classes.index(target))
        ours = np.array(ours)
        order = rng.permutation(len(ours))
        n_val, n_test = len(ours) // 10, (len(ours) * 15) // 100
        val, test, trn = order[:n_val], order[n_val:n_val + n_test], order[n_val + n_test:]
        parts["train"].append((np.concatenate([x1[trn], x2[trn]]), np.concatenate([ours[trn], ours[trn]])))
        parts["val"].append((x1[val], ours[val]))
        parts["test"].append((x1[test], ours[test]))
        sources[dataset] = len(ours)
        print(f"{dataset}: {len(ours)} photos, {len(set(ours.tolist()))} classes", flush=True)

    join = lambda name: (np.concatenate([x for x, _ in parts[name]]), np.concatenate([y for _, y in parts[name]]))
    (train_x, train_y), (val_x, val_y), (test_x, test_y) = join("train"), join("val"), join("test")
    counts = np.bincount(train_y, minlength=len(classes)).astype(np.float64)
    weights = torch.tensor(1.0 / np.sqrt(np.maximum(counts, 1)), dtype=torch.float32)
    weights = weights / weights.mean()
    print(f"{len(classes)} weed classes · train {len(train_y)} · val {len(val_y)} · test {len(test_y)}", flush=True)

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
    model = nn.Sequential(backbone.cpu(), head, nn.Softmax(dim=1)).eval()
    os.makedirs(args.out, exist_ok=True)
    onnx_path = os.path.join(args.out, "weed-id.onnx")
    torch.onnx.export(model, torch.rand(1, 3, SIZE, SIZE), onnx_path, input_names=["image"], output_names=["probabilities"],
                      dynamic_axes={"image": {0: "batch"}, "probabilities": {0: "batch"}}, opset_version=17, dynamo=False)
    import json
    with open(os.path.join(args.out, "weed-id.json"), "w") as file:
        json.dump({"classes": classes, "inputSize": SIZE, "testAccuracy": round(test_accuracy * 100, 2), "validationAccuracy": round(best * 100, 2),
                   "perClassAccuracy": per_class, "sources": sources,
                   "trainedOn": "MH Weed16 (Maharashtra) + rice-field weeds (Hugging Face), MobileNetV3-Large transfer learning"}, file, indent=1)
    print(f"Validation {best * 100:.2f}% · test {test_accuracy * 100:.2f}% -> {onnx_path}", flush=True)


if __name__ == "__main__":
    main()
