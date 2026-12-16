// Local models on your own PC: Ollama (text), Automatic1111/Forge and ComfyUI (images; ComfyUI can also run video workflows).
import { getConfig } from "../lib/store.js";
import { fetchJson, fetchBuffer, sleep, ASPECTS } from "../lib/util.js";
import { ensureComfy, ensureOllama, holdComfy } from "../lib/launcher.js";

const cfg = () => getConfig().local;
const trim = (u) => (u || "").replace(/\/+$/, "");

const HOW_TO_START = {
  Automatic1111: "Install and start Automatic1111 or Forge with the --api flag, or pick the ComfyUI (local) model if you use ComfyUI.",
  ComfyUI: "Robin starts ComfyUI by itself when it finds it in your user folder (ComfyUI or ComfyUI_windows_portable). If yours is elsewhere, put its folder in Settings → Local → ComfyUI folder, or start it yourself. No ComfyUI? Pick \"Your GPU\" in the model list instead: it runs in the browser with nothing to install.",
  Ollama: "Install Ollama from ollama.com, then in a terminal run: ollama pull qwen3:8b",
};

// Turn "fetch failed" into a helpful message when a local app isn't running.
async function reach(name, url, fn) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof TypeError || /fetch failed|ECONNREFUSED/i.test(e.message)) throw new Error(`${name} isn't running on this PC (looked at ${url}). ${HOW_TO_START[name] || "Start it, then try again."}`);
    throw e;
  }
}

// ---------- Ollama: Robin's local brain ----------
// The model in Settings if it's installed, otherwise the best installed chat model (Qwen first).
let tags = { at: 0, url: "", names: [] };
export async function pickModel() {
  const { ollamaUrl, ollamaModel } = cfg();
  await ensureOllama(ollamaUrl).catch(() => {});
  if (Date.now() - tags.at > 30000 || tags.url !== ollamaUrl) {
    const r = await reach("Ollama", ollamaUrl, () => fetchJson(`${trim(ollamaUrl)}/api/tags`, {}, "Ollama"));
    tags = { at: Date.now(), url: ollamaUrl, names: (r.models || []).map((m) => m.name) };
  }
  const names = tags.names;
  const want = (ollamaModel || "qwen3:8b").trim();
  const hit = names.find((n) => n === want || n === `${want}:latest`) || names.find((n) => n.split(":")[0] === want.split(":")[0]);
  if (hit) return hit;
  const chat = names.filter((n) => !/embed|bge|nomic|minilm|rerank/i.test(n));
  if (chat.length) return chat.find((n) => /qwen/i.test(n)) || chat[0];
  throw new Error("Ollama has no model yet. Open a terminal and run: ollama pull qwen3:8b (about 5 GB)");
}

const stripThink = (s = "") => String(s).replace(/<think>[\s\S]*?<\/think>/g, "").trim();
async function ollamaChat(body) {
  const { ollamaUrl } = cfg();
  const call = (b) => reach("Ollama", ollamaUrl, () => fetchJson(`${trim(ollamaUrl)}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }, "Ollama"));
  try {
    return await call(body);
  } catch (e) {
    // Older models: no "think" switch, or no image input.
    if (/think/i.test(e.message) && "think" in body) { const { think, ...rest } = body; return call(rest); }
    if (/tools/i.test(e.message) && body.tools) throw new Error(`The local model (${body.model}) can't use tools. Pick a model that can, e.g. run: ollama pull qwen3:8b`);
    throw e;
  }
}

export async function text({ system, prompt, media = [], json = false, ctx = 8192 }) {
  const images = media.filter((m) => m.mime.startsWith("image/")).map((m) => m.base64);
  const model = await pickModel();
  const res = await ollamaChat({
    model,
    stream: false,
    think: false,
    ...(json ? { format: "json" } : {}),
    options: { num_ctx: ctx },
    messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt, ...(images.length ? { images } : {}) }],
  });
  return stripThink(res.message?.content);
}

/**
 * Claude-style chat on the local model, so the agent loop works unchanged: takes Anthropic-format messages and
 * tools, returns { content: [text / tool_use blocks], stop_reason }. Chats can switch between Claude and local.
 */
export async function chatLikeClaude({ system, messages, tools = [], maxTokens = 4096 }) {
  const model = await pickModel();
  const names = new Map(); // tool_use_id -> tool name
  const out = system ? [{ role: "system", content: system }] : [];
  for (const m of messages) {
    const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content || [];
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    if (m.role === "assistant") {
      const calls = blocks.filter((b) => b.type === "tool_use").map((b) => (names.set(b.id, b.name), { function: { name: b.name, arguments: b.input || {} } }));
      if (text || calls.length) out.push({ role: "assistant", content: text, ...(calls.length ? { tool_calls: calls } : {}) });
      continue;
    }
    for (const b of blocks.filter((x) => x.type === "tool_result")) {
      const c = typeof b.content === "string" ? b.content : Array.isArray(b.content) ? b.content.map((x) => x.text || "").join("\n") : JSON.stringify(b.content);
      out.push({ role: "tool", tool_name: names.get(b.tool_use_id) || "", content: c.slice(0, 12000) });
    }
    // Images are listed by media id in the text; Qwen3 doesn't read pictures, so they aren't sent.
    if (text) out.push({ role: "user", content: text });
  }
  const res = await ollamaChat({
    model,
    stream: false,
    think: false,
    messages: out,
    options: { num_ctx: 16384, num_predict: maxTokens },
    ...(tools.length ? { tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })) } : {}),
  });
  const msg = res.message || {};
  const content = [];
  const said = stripThink(msg.content);
  if (said) content.push({ type: "text", text: said });
  for (const c of msg.tool_calls || []) {
    let input = c.function?.arguments ?? {};
    if (typeof input === "string") try { input = JSON.parse(input); } catch { input = {}; }
    content.push({ type: "tool_use", id: `tl_${Math.random().toString(36).slice(2, 10)}`, name: c.function?.name || "", input });
  }
  return { content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", model };
}

export async function a1111({ prompt, aspect = "9:16", n = 1, negative = "" }) {
  const { w, h } = ASPECTS[aspect] || ASPECTS["9:16"];
  const res = await reach("Automatic1111", cfg().a1111Url, () => fetchJson(
    `${trim(cfg().a1111Url)}/sdapi/v1/txt2img`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt, negative_prompt: negative, width: Math.round(w / 64) * 64, height: Math.round(h / 64) * 64, steps: 28, batch_size: n }),
    },
    "Automatic1111",
  ));
  return (res.images || []).map((b) => ({ buffer: Buffer.from(b, "base64"), mime: "image/png" }));
}

// Default ComfyUI workflow (API format): SDXL text-to-image. Replace it in Settings with your own exported
// "Save (API Format)" JSON - use {{prompt}}, {{negative}}, {{width}}, {{height}}, {{seed}} as placeholders.
export const DEFAULT_COMFY_WORKFLOW = {
  "3": { class_type: "KSampler", inputs: { seed: "{{seed}}", steps: 28, cfg: 6, sampler_name: "dpmpp_2m", scheduler: "karras", denoise: 1, model: ["4", 0], positive: ["6", 0], negative: ["7", 0], latent_image: ["5", 0] } },
  "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "sd_xl_base_1.0.safetensors" } },
  "5": { class_type: "EmptyLatentImage", inputs: { width: "{{width}}", height: "{{height}}", batch_size: 1 } },
  "6": { class_type: "CLIPTextEncode", inputs: { text: "{{prompt}}", clip: ["4", 1] } },
  "7": { class_type: "CLIPTextEncode", inputs: { text: "{{negative}}", clip: ["4", 1] } },
  "8": { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
  "9": { class_type: "SaveImage", inputs: { filename_prefix: "robin", images: ["8", 0] } },
};

function fill(node, vars) {
  if (typeof node === "string") {
    const whole = /^\{\{(\w+)\}\}$/.exec(node);
    if (whole && whole[1] in vars) return vars[whole[1]];
    return node.replace(/\{\{(\w+)\}\}/g, (_, k) => (k in vars ? String(vars[k]) : _));
  }
  if (Array.isArray(node)) return node.map((x) => fill(x, vars));
  if (node && typeof node === "object") return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, fill(v, vars)]));
  return node;
}

// Z-Image Turbo (Tongyi): fast, photoreal, 8-9 steps. Needs the diffusion model, the Qwen3-4B text encoder and the Flux "ae" VAE.
export const ZIMAGE_WORKFLOW = (unet, clip, vae) => ({
  "1": { class_type: "UNETLoader", inputs: { unet_name: unet, weight_dtype: "default" } },
  "2": { class_type: "CLIPLoader", inputs: { clip_name: clip, type: "lumina2" } },
  "3": { class_type: "VAELoader", inputs: { vae_name: vae } },
  "4": { class_type: "ModelSamplingAuraFlow", inputs: { model: ["1", 0], shift: 3 } },
  "5": { class_type: "CLIPTextEncode", inputs: { text: "{{prompt}}", clip: ["2", 0] } },
  "6": { class_type: "ConditioningZeroOut", inputs: { conditioning: ["5", 0] } },
  "7": { class_type: "EmptySD3LatentImage", inputs: { width: "{{width}}", height: "{{height}}", batch_size: 1 } },
  "8": { class_type: "KSampler", inputs: { seed: "{{seed}}", steps: 9, cfg: 1, sampler_name: "res_multistep", scheduler: "simple", denoise: 1, model: ["4", 0], positive: ["5", 0], negative: ["6", 0], latent_image: ["7", 0] } },
  "9": { class_type: "VAEDecode", inputs: { samples: ["8", 0], vae: ["3", 0] } },
  "10": { class_type: "SaveImage", inputs: { filename_prefix: "robin", images: ["9", 0] } },
});

// Pick a workflow that matches the models this ComfyUI actually has.
async function autoWorkflow(base) {
  const list = (folder) => fetchJson(`${base}/models/${folder}`, {}, "ComfyUI").catch((e) => (e instanceof TypeError || /fetch failed|ECONNREFUSED/i.test(e.message) ? Promise.reject(e) : []));
  const [diff, unet, ckpts, te, vae] = await reach("ComfyUI", base, () => Promise.all(["diffusion_models", "unet", "checkpoints", "text_encoders", "vae"].map(list)));
  const find = (arr, re) => (arr || []).find((f) => re.test(f));
  const z = find(diff, /z[-_ ]?image/i) || find(unet, /z[-_ ]?image.*\.safetensors$/i);
  const qwen = find(te, /qwen[-_ ]?3[-_ ]?4b/i);
  const ae = find(vae, /(^|[\\/])ae\.safetensors$/i) || find(vae, /flux.*ae|ae[-_]?flux/i);
  if (z && qwen && ae) return { wf: ZIMAGE_WORKFLOW(z, qwen, ae), label: "Z-Image Turbo" };
  if (ckpts?.length) {
    const ckpt = find(ckpts, /xl/i) || ckpts[0];
    const wf = structuredClone(DEFAULT_COMFY_WORKFLOW);
    wf["4"].inputs.ckpt_name = ckpt;
    return { wf, label: ckpt };
  }
  throw new Error("ComfyUI is running but has no image model Robin can use. Add Z-Image Turbo (diffusion model + qwen_3_4b text encoder + ae VAE) or any SDXL checkpoint in ComfyUI/models/checkpoints, or paste your own workflow in Settings → Local.");
}

export async function comfy(opts) {
  const base = trim(cfg().comfyUrl);
  const release = holdComfy(base, cfg().comfyIdleMinutes ?? 0);
  try {
    return await comfyRun(base, opts);
  } finally {
    release();
  }
}

async function comfyRun(base, { prompt, aspect = "9:16", negative = "blurry, lowres, watermark, text", onProgress = () => {} }) {
  await ensureComfy(base, { configuredPath: cfg().comfyPath, onProgress });
  const { w, h } = ASPECTS[aspect] || ASPECTS["9:16"];
  let wf;
  let label = "your workflow";
  if (cfg().comfyWorkflow?.trim()) {
    try {
      wf = JSON.parse(cfg().comfyWorkflow);
    } catch {
      throw new Error("ComfyUI workflow in Settings is not valid JSON.");
    }
  } else {
    ({ wf, label } = await autoWorkflow(base));
  }
  onProgress(3, `ComfyUI · ${label}`);
  const graph = fill(wf, { prompt, negative, width: Math.round(w / 64) * 64, height: Math.round(h / 64) * 64, seed: Math.floor(Math.random() * 1e15) });
  const { prompt_id } = await reach("ComfyUI", base, () => fetchJson(`${base}/prompt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: graph }) }, "ComfyUI"));
  const started = Date.now();
  for (;;) {
    await sleep(2000);
    const hist = await fetchJson(`${base}/history/${prompt_id}`, {}, "ComfyUI history");
    const entry = hist[prompt_id];
    if (entry?.status?.status_str === "error") {
      const msg = (entry.status.messages || []).find((m) => m[0] === "execution_error")?.[1]?.exception_message;
      throw new Error(`ComfyUI couldn't finish (${label})${msg ? `: ${String(msg).trim().slice(0, 200)}` : " - check the ComfyUI window."}`);
    }
    if (entry?.outputs && Object.keys(entry.outputs).length) {
      const files = [];
      for (const out of Object.values(entry.outputs)) for (const f of [...(out.images || []), ...(out.gifs || []), ...(out.videos || [])]) files.push(f);
      return Promise.all(files.map((f) => fetchBuffer(`${base}/view?filename=${encodeURIComponent(f.filename)}&subfolder=${encodeURIComponent(f.subfolder || "")}&type=${f.type || "output"}`)));
    }
    onProgress(Math.min(90, (Date.now() - started) / 1000), "ComfyUI is working…");
    if (Date.now() - started > 15 * 60 * 1000) throw new Error("ComfyUI timed out.");
  }
}

export async function test() {
  const results = [];
  const { ollamaUrl, a1111Url, comfyUrl } = cfg();
  for (const [name, url] of [["Ollama", `${trim(ollamaUrl)}/api/tags`], ["A1111", `${trim(a1111Url)}/sdapi/v1/sd-models`], ["ComfyUI", `${trim(comfyUrl)}/system_stats`]]) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2500) });
      results.push(`${name}: ${r.ok ? "online" : `HTTP ${r.status}`}`);
    } catch {
      results.push(`${name}: offline`);
    }
  }
  return results.join(" · ");
}
