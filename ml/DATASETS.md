# Datasets for the Kisaan Sathi leaf-disease model

All on Hugging Face, downloadable without an account (checked 12 Oct 2026).
"In train_multi.py" = already wired into `ml/train_multi.py`.

## Already used
| Dataset | Crop | Photos | Classes |
|---|---|---|---|
| BrandonFors/Plant-Diseases-PlantVillage-Dataset | 14 crops (lab photos) | 54,305 | 38 |

## Ready in train_multi.py (not yet trained)
| Dataset | Crop | Photos | Classes |
|---|---|---|---|
| Project-AgML/rice_leaf_disease_classification_india | Rice (India) | 5,932 | bacterial blight, blast, brown spot, tungro |
| Project-AgML/rice_leaf_disease_classification | Rice | 3,829 | + healthy, leaf scald, sheath blight |
| Project-AgML/sugarcane_leaf_disease_classification | Sugarcane | 6,748 | 11 (smut, rusts, grassy shoot, pokkah boeng, viral…) |
| Project-AgML/cotton_leaf_disease_classification (raw) | Cotton | 1,373 | alternaria, bacterial blight, fusarium & verticillium wilt, healthy |
| Project-AgML/soybean_leaf_disease_classification | Soybean | 1,176 | bacterial blight, septoria brown spot, vein necrosis, healthy |
| Project-AgML/groundnut_leaf_disease_classification | Groundnut | 1,720 | leaf spot, alternaria, rosette, rust, healthy |
| Project-AgML/mango_leaf_disease_classification | Mango | 4,000 | 8 |
| WaruniSHA/chilli-diseases | Chilli | 1,047 | anthracnose, cercospora, leaf curl, powdery mildew, healthy |

## Recommended next (most useful for Indian farmers)
| Dataset | Crop | Photos | Why |
|---|---|---|---|
| **Project-AgML/paddy_disease_classification** | Rice (Paddy Doctor, Tamil Nadu field photos) | 10,407 | 10 classes incl. hispa, dead heart, downy mildew, bacterial streak — real Indian field photos |
| **Project-AgML/MH_SoyaHealthVision_disease_classification_leaf** | Soybean (Maharashtra) | 2,782 | rust, mosaic, frog-eye, semilooper caterpillar — very relevant for MP/Maharashtra |
| **Project-AgML/plant_doc_classification** (PlantDoc) | 13 crops, **field photos** | 2,569 | fixes PlantVillage's lab-photo bias for tomato/potato/maize/apple… |
| Project-AgML/groundnut_leaf_disease_classification_2 | Groundnut | 3,058 | early/late leaf spot, rust, nutrient deficiency |
| Project-AgML/OkraDiseaseNet_disease_classification | Okra (bhindi) | 1,495 | alternaria, cercospora, downy mildew, leaf curl virus (large files: 8.8 GB) |
| Project-AgML/COLD_onion_leaf_disease_classification | Onion | ~800 raw | purple blotch, stemphylium, iris yellow virus |
| Project-AgML/eggplant_leaf_disease_classification | Brinjal | ~3,100 raw | cercospora, phytophthora, mosaic, powdery mildew, aphids |
| Project-AgML/lentil_disease_classification | Lentil (masoor) | 5,349 | ascochyta, rust, powdery mildew |
| Project-AgML/potato_leaf_disease_classification | Potato (field) | 3,076 | bacteria/fungi/virus/pest/nematode groups |
| Project-AgML/banana_leaf_disease_classification | Banana | 1,288 | sigatoka, xanthomonas |
| Project-AgML/citrus_fruit_leaf_disease_classification | Citrus | 759 | canker, greening, black spot |
| Project-AgML/papaya_leaf_disease_classification_bangladesh | Papaya | ~1,400 raw | leaf curl, mosaic, ring spot, mealybug, mite |
| Project-AgML/crop_pest_disease_classification | Cashew, cassava, maize, tomato (pests + disease) | 25,170 raw | fall armyworm, grasshopper, leaf beetle… (8.4 GB) |

## Not usable / gaps
- **Wheat: no RGB leaf-disease classification set found.** `wheat_disease_detection` is object detection with unnamed classes;
  `wheat_mosaic_classification_multispectral` is multispectral, 424 images. `kimberlyramirez44743/wheat`, `linhle2290/wheat` are ~440 GB non-disease data.
  Option: Kaggle "Wheat Leaf Disease" / "Wheat Plant Diseases" sets (need a Kaggle API token), or keep wheat on the cloud AI.
- Mustard, chickpea, pigeon pea, pearl millet: no disease classification sets found (only plant-detection "image safari" sets).
