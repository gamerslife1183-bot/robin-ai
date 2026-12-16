// Routes every request to the right provider, and runs long generations as background jobs.
import * as anthropic from "../providers/anthropic.js";
import * as google from "../providers/google.js";
import * as openai from "../providers/openai.js";
import * as fal from "../providers/fal.js";
import * as replicate from "../providers/replicate.js";
import * as elevenlabs from "../providers/elevenlabs.js";
import * as local from "../providers/local.js";
import { testSearch } from "./localweb.js";
import { getConfig, getDb, saveDb, saveMedia, uid, activeBrand, logUsage, estimateCost } from "./store.js";
import { splitModel } from "./models.js";

export const providers = { anthropic, google, openai, fal, replicate, elevenlabs, local, vertex: { test: google.testVertex }, tavily: { test: () => testSearch("tavily") }, brave: { test: () => testSearch("brave") } };

// ---------- brand context ("Brain") ----------
export function brandContext() {
  const mem = getDb().memories || [];
  const memText = mem.length ? `\n\n<memories>\nThings the user asked Robin to always remember:\n${mem.map((m) => `- ${m.text}`).join("\n")}\n</memories>` : "";
  return brandOnly() + memText;
}
function brandOnly() {
  const b = activeBrand();
  if (!b) return "";
  const lines = [
    `Active brand: ${b.name}`,
    b.product && `Product: ${b.product}`,
    b.audience && `Target audience: ${b.audience}`,
    b.tone && `Brand voice / tone: ${b.tone}`,
    b.usps && `Key benefits / USPs: ${b.usps}`,
    b.offer && `Current offer / CTA: ${b.offer}`,
    b.avoid && `Never say / avoid: ${b.avoid}`,
  ].filter(Boolean);
  return `\n\n<brand>\n${lines.join("\n")}\n</brand>`;
}

// ---------- text ----------
// Robin's brain runs locally (Ollama) when it's set to a local model or there is no Claude key.
export const useLocalBrain = () => {
  const c = getConfig();
  return (c.defaults.llm || "").startsWith("local:") || !c.keys?.anthropic;
};
const hasKey = (p) => p === "local" || !!(getConfig().keys?.[p] || (p === "google" && getConfig().keys?.vertex));

export async function llm({ system = "", prompt, media = [], model, json = false, effort, maxTokens }) {
  const id = model || getConfig().defaults.llm;
  let { provider, model: m } = splitModel(id);
  if (!hasKey(provider)) provider = "local"; // no key for the chosen brain: use the local model instead
  const sys = system + brandContext() + (json ? "\n\nReply with valid JSON only, no prose and no code fences." : "");
  switch (provider) {
    case "anthropic":
      return anthropic.text({ model: m, system: sys, prompt, media, effort: effort || getConfig().defaults.effort });
    case "google":
      return google.text({ model: m, system: sys, prompt, media, json });
    case "openai":
      return openai.text({ model: m, system: sys, prompt, media });
    case "local":
      return local.text({ system: sys, prompt, media, json, ctx: 16384, maxTokens });
    default:
      throw new Error(`Unknown text model ${id}`);
  }
}

// Vision/video understanding. Video files and YouTube links need Gemini; images work with Claude/GPT too.
export async function vision({ prompt, media = [], youtube, system = "", json = false }) {
  const hasVideo = youtube || media.some((m) => m.mime.startsWith("video/") || m.mime.startsWith("audio/"));
  let id = getConfig().defaults.vision;
  if (hasVideo && !id.startsWith("google:")) id = "google:gemini-2.5-flash";
  const { provider, model } = splitModel(id);
  if (provider === "google") return google.text({ model, system, prompt, media, youtube, json });
  return llm({ system, prompt, media, model: id, json });
}

// ---------- media ----------
// ---------- prompts for local image models ----------
// Local models (Z-Image, SDXL, Flux in ComfyUI / A1111) take the words literally: "make a banna image" comes
// back as a poster with made-up lettering. Gemini and GPT Image cope with that, local models don't. So for them
// Robin strips command wording and, for short prompts, has a quick, cheap model write a clear picture description.
const COMMAND = /^(please\s+)?((can|could|would)\s+you\s+)?(make|create|generate|draw|render|paint|design|produce|give\s+me|show\s+me|i\s+want|i\s+need)\s+(me\s+)?/i;
export function tidyImagePrompt(p = "") {
  let s = String(p).replace(/\s+/g, " ").trim();
  if (!COMMAND.test(s)) return s;
  s = s.replace(COMMAND, "").replace(/^(an?|the|some)\s+/i, "");
  s = s.replace(/^(image|picture|photo|pic|illustration|drawing)\s+(of|showing|with)\s+/i, "");
  s = s.replace(/\s+(image|picture|photo|pic|illustration|drawing)\s*[.!]*$/i, "");
  return s ? `A high-quality realistic photo of ${s}` : p;
}
const IMAGE_PROMPT_SYS = `You turn a user's request into a prompt for a text-to-image model that follows words literally.
- Fix spelling mistakes (for example "banna" means "banana").
- Describe the subject concretely: what it is, where it is, lighting, camera or art style. Default to a realistic photo unless a style is asked for.
- Do not put any text, letters, words, logos, captions or signs in the picture unless the user clearly asks for text; if they do, give the exact words in double quotes.
- Keep every detail the user gave. One paragraph, at most 70 words. Reply with the prompt only.`;
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
// A short rewrite with the cheapest model there is a key for (no brand context: this is only about the picture).
async function quickText(system, prompt) {
  const k = getConfig().keys || {};
  const tries = [];
  if (k.anthropic) tries.push(() => anthropic.text({ model: "claude-haiku-5-5", system, prompt, effort: "low" }));
  // Google retires model versions for new keys, so the "-latest" alias goes first.
  if (k.google || k.vertex) for (const model of ["gemini-flash-lite-latest", "gemini-3.5-flash-lite", "gemini-2.5-flash"]) tries.push(() => google.text({ model, system, prompt }));
  if (k.openai) tries.push(() => openai.text({ model: "gpt-4.1-mini", system, prompt }));
  tries.push(() => local.text({ system, prompt }));
  for (const t of tries) {
    try {
      const out = String(await withTimeout(t(), 20000)).trim();
      if (out) return out;
    } catch {}
  }
  return "";
}
export async function localImagePrompt(prompt, onProgress = () => {}) {
  // Studio's UGC look wraps the idea as "Subject: ...\n\n<style>": only the subject needs fixing.
  const m = /^Subject:\s*([^\n]+)/.exec(prompt);
  const idea = (m ? m[1] : prompt).trim();
  if (!idea || idea.split(/\s+/).length > 40) return prompt; // a detailed prompt is used as written
  onProgress(8, "Writing a clear prompt for the local model…");
  let better = (await quickText(IMAGE_PROMPT_SYS, idea)).replace(/^(prompt|image prompt)\s*:\s*/i, "").replace(/^["'“]|["'”]$/g, "").trim();
  if (!better || better.length > 1200) better = tidyImagePrompt(idea);
  return m ? prompt.replace(m[0], `Subject: ${better}`) : better;
}

// No key for the chosen image model (nothing connected yet): generate on ComfyUI on this PC instead.
export const effectiveImageModel = (id) => (hasKey(splitModel(id).provider) ? id : "local:comfyui");

export async function genImage({ model, prompt, aspect = "9:16", refs = [], n = 1, onProgress = () => {} }) {
  const id = effectiveImageModel(model || getConfig().defaults.image);
  const { provider, model: m } = splitModel(id);
  onProgress(10, `Generating with ${id}…`);
  switch (provider) {
    case "google":
      return google.image({ model: m, prompt, aspect, refs, n });
    case "openai":
      return openai.image({ model: m, prompt, aspect, refs, n });
    case "fal":
      return fal.image({ model: m, prompt, aspect, refs, n, onProgress });
    case "replicate":
      return replicate.image({ model: m, prompt, aspect, refs, onProgress });
    case "local": {
      const p = await localImagePrompt(prompt, onProgress);
      const files = m === "comfyui" ? await local.comfy({ prompt: p, aspect, refs, onProgress }) : await local.a1111({ prompt: p, aspect, n });
      return files.map((f) => Object.assign(f, { sentPrompt: p }));
    }
    default:
      throw new Error(`Unknown image model ${id}`);
  }
}

export async function genVideo({ model, prompt, aspect = "9:16", duration = 8, image, lastFrame, onProgress = () => {} }) {
  const id = model || getConfig().defaults.video;
  const { provider, model: m } = splitModel(id);
  onProgress(3, `Starting ${id}…`);
  switch (provider) {
    case "google":
      return google.video({ model: m, prompt, aspect, image, lastFrame, onProgress });
    case "openai":
      return openai.video({ model: m, prompt, aspect, duration, image, onProgress });
    case "fal":
      return fal.video({ model: m, prompt, aspect, duration, image, lastFrame, onProgress });
    case "replicate":
      return replicate.video({ model: m, prompt, aspect, duration, image, onProgress });
    case "local": {
      const [file] = await local.comfy({ prompt: await localImagePrompt(prompt, onProgress), aspect, onProgress });
      return file;
    }
    default:
      throw new Error(`Unknown video model ${id}`);
  }
}

export async function tts({ model, voice, text, instructions }) {
  const d = getConfig().defaults;
  const id = model || d.tts;
  const { provider, model: m } = splitModel(id);
  if (provider === "openai") return openai.tts({ model: m, voice: voice || d.voice || "alloy", text, instructions });
  if (provider === "elevenlabs") return elevenlabs.tts({ model: m, voice: voice || d.voice, text });
  throw new Error(`Unknown voice model ${id}`);
}

export async function lipsync({ model, image, video, audio, prompt, onProgress }) {
  const id = model || getConfig().defaults.lipsync;
  const { provider, model: m } = splitModel(id);
  if (provider !== "fal") throw new Error("Lip-sync currently runs through fal.ai models.");
  return fal.lipsync({ model: m, image, video, audio, prompt, onProgress });
}

// ---------- jobs ----------
const live = new Map();

// Jobs that were running when the app stopped can't resume.
for (const j of getDb().jobs) if (j.status === "running" || j.status === "queued") Object.assign(j, { status: "failed", error: "Interrupted (Robin was restarted)" });

export function startJob(type, params, fn) {
  const job = { id: uid("j_"), type, status: "running", progress: 1, message: "Starting…", params, outputs: [], result: null, error: null, createdAt: Date.now(), updatedAt: Date.now() };
  getDb().jobs.unshift(job);
  getDb().jobs = getDb().jobs.slice(0, 500);
  saveDb();
  const ctx = {
    job,
    progress(p, message) {
      job.progress = Math.max(job.progress, Math.round(p));
      if (message) job.message = message;
      job.updatedAt = Date.now();
    },
    save(buffer, mime, info = {}) {
      const m = saveMedia(buffer, mime, { ...info, jobId: job.id });
      const model = info.model || "";
      const cost = info.free ? 0 : estimateCost(model, info.seconds || params?.duration || 8);
      if (cost) logUsage({ provider: model.split(":")[0], model, kind: m.kind, units: 1, cost, source: info.source });
      job.outputs.push(m.id);
      saveDb();
      return m;
    },
  };
  const p = (async () => {
    try {
      const result = await fn(ctx);
      Object.assign(job, { status: "done", progress: 100, message: "Done", result: result ?? null, updatedAt: Date.now() });
    } catch (e) {
      console.error(`[job ${job.id}]`, e);
      Object.assign(job, { status: "failed", error: e.message || String(e), updatedAt: Date.now() });
    } finally {
      live.delete(job.id);
      saveDb();
    }
  })();
  live.set(job.id, p);
  return job;
}

export function waitJob(id) {
  return live.get(id) || Promise.resolve();
}
