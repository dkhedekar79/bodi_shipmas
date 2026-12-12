// Downloads the free, pretrained MediaPipe models into models/. They ship inside the
// extension; nothing is fetched at runtime.
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = "https://storage.googleapis.com/mediapipe-models/";
const models = {
  "efficientdet_lite2.tflite": "object_detector/efficientdet_lite2/float16/latest/efficientdet_lite2.tflite", // COCO, includes "cell phone"; more accurate than Lite0 on small objects
  "face_landmarker.task": "face_landmarker/face_landmarker/float16/latest/face_landmarker.task", // head angle + eye gaze (eyeLook* blendshapes)
  "pose_landmarker_lite.task": "pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task",
  "hand_landmarker.task": "hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task",
};
mkdirSync(join(root, "models"), { recursive: true });
for (const [name, path] of Object.entries(models)) {
  const dest = join(root, "models", name);
  if (existsSync(dest) && !process.argv.includes("--force")) { console.log("have", name); continue; }
  const r = await fetch(base + path);
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
  console.log("fetched", name);
}
