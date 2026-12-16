// Tiny JSON-file storage for Robin.ai. Everything lives in ./data next to the app.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "..");
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, "data");
export const MEDIA_DIR = path.join(DATA_DIR, "media");
const DB_FILE = path.join(DATA_DIR, "db.json");
const CONFIG_FILE = path.join(DATA_DIR, "config.json");

fs.mkdirSync(MEDIA_DIR, { recursive: true });

export const DEFAULT_CONFIG = {
  keys: {
    anthropic: "",
    google: "",
    vertex: "",
    tavily: "",
    brave: "",
    openai: "",
    fal: "",
    replicate: "",
    elevenlabs: "",
  },
  local: {
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen3:8b",
    a1111Url: "http://127.0.0.1:7860",
    comfyUrl: "http://127.0.0.1:8188",
    comfyWorkflow: "",
    comfyPath: "",
    brain: "auto", // local brain: auto (Ollama, else ComfyUI) | ollama | comfyui
    autoBrain: true, // with ComfyUI on this PC, install Ollama + the brain model by itself at start
    comfyIdleMinutes: 0, // stop a ComfyUI that Robin started: 0 = after the task, -1 = keep it running
    ffmpegPath: "ffmpeg",
  },
  defaults: {
    llm: "anthropic:claude-opus-5-5",
    effort: "medium",
    vision: "google:gemini-2.5-flash",
    image: "google:gemini-2.5-flash-image",
    edit: "google:gemini-2.5-flash-image",
    video: "google:veo-3.1-fast-generate-preview",
    tts: "openai:gpt-4o-mini-tts",
    voice: "alloy",
    lipsync: "fal:fal-ai/kling-video/v1/pro/ai-avatar",
  },
};

const EMPTY_DB = {
  media: [], // {id, kind:'image'|'video'|'audio', file, mime, prompt, model, source, createdAt, meta}
  jobs: [], // {id, type, status, progress, message, params, outputs:[mediaId], error, createdAt, updatedAt}
  actors: [], // {id, name, mediaId, description, voice, createdAt}
  brands: [], // {id, name, product, audience, tone, usps, avoid, mediaIds, createdAt}
  chats: [], // {id, title, messages:[], createdAt}
  flows: [], // {id, name, steps:[], createdAt}
  competitors: [], // {id, name, website, notes, reports:[], lastScan}
  research: [], // {id, type, query, result, createdAt}
  projects: [], // timeline projects {id, name, aspect, clips:[], captions:[], createdAt}
  memories: [], // {id, text, createdAt}
  skills: [], // {id, name, description, instructions, createdAt}
  usage: [], // {at, provider, model, kind, units, cost}
  canvases: [], // node-graph flows {id, name, nodes, edges}
  activeBrandId: null,
};

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return structuredClone(fallback);
  }
}

function deepMerge(base, over) {
  const out = structuredClone(base);
  for (const [k, v] of Object.entries(over || {})) {
    if (v && typeof v === "object" && !Array.isArray(v) && typeof out[k] === "object") out[k] = deepMerge(out[k], v);
    else out[k] = v;
  }
  return out;
}

let db = { ...structuredClone(EMPTY_DB), ...readJson(DB_FILE, EMPTY_DB) };
let config = deepMerge(DEFAULT_CONFIG, readJson(CONFIG_FILE, {}));

let saveTimer = null;
export function saveDb() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFileSync(DB_FILE + ".tmp", JSON.stringify(db, null, 2));
    fs.renameSync(DB_FILE + ".tmp", DB_FILE);
  }, 150);
}

export const getDb = () => db;
export const getConfig = () => config;

export function setConfig(patch) {
  config = deepMerge(config, patch);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
  return config;
}

// Config sent to the browser: keys are masked, never returned in full.
export function publicConfig() {
  const c = structuredClone(config);
  for (const k of Object.keys(c.keys)) {
    const v = c.keys[k];
    c.keys[k] = v ? `••••${v.slice(-4)}` : "";
  }
  return c;
}

export const uid = (p = "") => p + crypto.randomBytes(6).toString("hex");

const EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/ogg": "ogg",
};

export function kindOf(mime = "") {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "file";
}

export function saveMedia(buffer, mime, info = {}) {
  const id = uid("m_");
  const file = `${id}.${EXT[mime] || "bin"}`;
  fs.writeFileSync(path.join(MEDIA_DIR, file), buffer);
  const item = {
    id,
    kind: kindOf(mime),
    file,
    mime,
    url: `/media/${file}`,
    prompt: info.prompt || "",
    model: info.model || "",
    source: info.source || "generated",
    jobId: info.jobId || null,
    meta: info.meta || {},
    createdAt: Date.now(),
  };
  db.media.unshift(item);
  saveDb();
  return item;
}

export function getMedia(id) {
  return db.media.find((m) => m.id === id);
}

export function readMedia(id) {
  const m = getMedia(id);
  if (!m) throw new Error(`Media ${id} not found`);
  const buffer = fs.readFileSync(path.join(MEDIA_DIR, m.file));
  return { ...m, buffer, base64: buffer.toString("base64") };
}

export function deleteMedia(id) {
  const m = getMedia(id);
  if (!m) return;
  try {
    fs.unlinkSync(path.join(MEDIA_DIR, m.file));
  } catch {}
  db.media = db.media.filter((x) => x.id !== id);
  saveDb();
}

export function activeBrand() {
  return db.brands.find((b) => b.id === db.activeBrandId) || null;
}

// ---------- usage / cost tracking (estimates) ----------
const PRICE = [
  // [match, $ per unit, unit]
  ["gemini-3-pro-image", 0.134, "image"],
  ["gemini-2.5-flash-image", 0.039, "image"],
  ["imagen-4.0-ultra", 0.06, "image"],
  ["imagen-4.0", 0.04, "image"],
  ["gpt-image-1", 0.07, "image"],
  ["flux-pro/v1.1-ultra", 0.06, "image"],
  ["kontext", 0.04, "image"],
  ["seedream", 0.03, "image"],
  ["flux-1.1-pro", 0.04, "image"],
  ["veo-3.1-fast", 0.15, "second"],
  ["veo-3.0-fast", 0.15, "second"],
  ["veo-3", 0.4, "second"],
  ["sora-2-pro", 0.3, "second"],
  ["sora-2", 0.1, "second"],
  ["kling-2.1-master", 0.28, "second"],
  ["kling", 0.1, "second"],
  ["seedance", 0.12, "second"],
  ["wan", 0.08, "second"],
  ["hailuo", 0.045, "second"],
  ["ai-avatar", 0.115, "second"],
  ["lipsync", 0.08, "second"],
  ["mmaudio", 0.01, "second"],
  ["tts", 0.01, "clip"],
  ["eleven", 0.03, "clip"],
  ["upscal", 0.03, "image"],
  ["birefnet", 0.01, "image"],
];
export function estimateCost(model = "", seconds = 8) {
  if (!model || model.startsWith("ffmpeg") || model.startsWith("local") || model === "upload") return 0;
  const hit = PRICE.find(([k]) => model.includes(k));
  if (!hit) return 0;
  return hit[2] === "second" ? hit[1] * seconds : hit[1];
}
export function logUsage(entry) {
  db.usage.unshift({ at: Date.now(), ...entry, cost: Math.round((entry.cost || 0) * 10000) / 10000 });
  db.usage = db.usage.slice(0, 5000);
  saveDb();
}
