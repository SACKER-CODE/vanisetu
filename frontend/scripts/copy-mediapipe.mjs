// Copies the MediaPipe WASM runtime into public/ so it is served locally (no CDN at demo time).
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const dest = join(root, "public", "mediapipe", "wasm");
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });
console.log("MediaPipe wasm copied to public/mediapipe/wasm");
