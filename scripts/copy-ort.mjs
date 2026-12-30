// Copies the ONNX Runtime WebAssembly engine into public/ort so the leaf-disease
// model runs from our own origin (offline-capable, and allowed by the CSP).
import { copyFileSync, mkdirSync } from "node:fs";

const from = "node_modules/onnxruntime-web/dist";
mkdirSync("public/ort", { recursive: true });
for (const file of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) copyFileSync(`${from}/${file}`, `public/ort/${file}`);
