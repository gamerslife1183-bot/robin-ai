// Local models on your own PC: Ollama (text), Automatic1111/Forge and ComfyUI (images; ComfyUI can also run video workflows).
import { getConfig } from "../lib/store.js";
import { fetchJson, fetchBuffer, sleep, ASPECTS } from "../lib/util.js";

const cfg = () => getConfig().local;
const trim = (u) => (u || "").replace(/\/+$/, "");

// Turn "fetch failed" into a helpful message when a local app isn't running.
async function reach(name, url, fn) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof TypeError || /fetch failed|ECONNREFUSED/i.test(e.message)) throw new Error(`Can't reach ${name} at ${url}. Is it running?${name === "Automatic1111" ? " (start it with --api)" : ""}`);
    throw e;
  }
}

export async function text({ system, prompt, media = [] }) {
  const { ollamaUrl, ollamaModel } = cfg();
  const images = media.filter((m) => m.mime.startsWith("image/")).map((m) => m.base64);
  const res = await reach("Ollama", ollamaUrl, () => fetchJson(
    `${trim(ollamaUrl)}/api/chat`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: ollamaModel,
        stream: false,
        messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt, ...(images.length ? { images } : {}) }],
      }),
    },
    "Ollama",
  ));
  return res.message?.content?.trim() || "";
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

export async function comfy({ prompt, aspect = "9:16", negative = "blurry, lowres, watermark, text", onProgress = () => {} }) {
  const base = trim(cfg().comfyUrl);
  const { w, h } = ASPECTS[aspect] || ASPECTS["9:16"];
  let wf = DEFAULT_COMFY_WORKFLOW;
  if (cfg().comfyWorkflow?.trim()) {
    try {
      wf = JSON.parse(cfg().comfyWorkflow);
    } catch {
      throw new Error("ComfyUI workflow in Settings is not valid JSON.");
    }
  }
  const graph = fill(wf, { prompt, negative, width: Math.round(w / 64) * 64, height: Math.round(h / 64) * 64, seed: Math.floor(Math.random() * 1e15) });
  const { prompt_id } = await reach("ComfyUI", base, () => fetchJson(`${base}/prompt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: graph }) }, "ComfyUI"));
  const started = Date.now();
  for (;;) {
    await sleep(2000);
    const hist = await fetchJson(`${base}/history/${prompt_id}`, {}, "ComfyUI history");
    const entry = hist[prompt_id];
    if (entry?.status?.status_str === "error") throw new Error("ComfyUI workflow failed - check the ComfyUI console.");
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
