// Robin "Your GPU" image generator: runs entirely inside the browser on the visitor's own graphics card (WebGPU).
// Nothing is sent to any server. The model is downloaded once (~1.9 GB) and kept in the browser's storage.
//
// Model: LCM-Dreamshaper v7 (MIT; based on Dreamshaper 7, CreativeML OpenRAIL-M: commercial use allowed),
// ONNX export by aislamov. Runtime: ONNX Runtime Web with the WebGPU backend.

const ORT_VERSION = "1.31.1";
const ORT_URL = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/ort.webgpu.min.mjs`;
const REPO = "https://huggingface.co/aislamov/lcm-dreamshaper-v7-onnx/resolve/main";
const FILES = {
  vocab: { path: "tokenizer/vocab.json", mb: 1 },
  merges: { path: "tokenizer/merges.txt", mb: 1 },
  text: { path: "text_encoder/model.onnx", mb: 235 },
  unet: { path: "unet/model.onnx", mb: 89 },
  unetData: { path: "unet/model.onnx_data", mb: 1569 },
  // Picture decoder: the standard Stable Diffusion 1.5 VAE exported with WebGPU-friendly ops (fixed 512 px tiles).
  vae: { path: "vae_decoder.onnx", mb: 189, repo: "https://huggingface.co/skillsafeai/dreamshaper-8-lcm-onnx-webgpu/resolve/main" },
};
export const MODEL_INFO = { name: "LCM-Dreamshaper v7", downloadGB: 2, license: "MIT + CreativeML OpenRAIL-M (commercial use allowed)" };

// Native size is 768 px; dimensions must be multiples of 64 and at least 512 (the decoder works in 512 px tiles).
export const GPU_SIZES = {
  "9:16": [576, 1024], "1:1": [768, 768], "4:5": [640, 800], "3:4": [576, 768], "2:3": [512, 768],
  "16:9": [1024, 576], "4:3": [768, 576], "3:2": [768, 512], "21:9": [1152, 512],
};

// ---------------------------------------------------------------- support check
export async function gpuSupport() {
  if (!("gpu" in navigator)) return { ok: false, why: "This browser has no WebGPU. Use a recent Chrome or Edge on a computer." };
  let adapter;
  try {
    adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  } catch {}
  if (!adapter) return { ok: false, why: "WebGPU is turned off or your graphics driver isn't supported. Update Chrome/Edge and your graphics driver." };
  const info = adapter.info || {};
  return { ok: true, gpu: [info.vendor, info.architecture, info.description].filter(Boolean).join(" ") || "GPU", f16: adapter.features.has("shader-f16") };
}

// Model files are kept in the browser's private file storage (OPFS): it handles multi-GB files, unlike the Cache API.
const DIR = "robin-gpu-v1";
const fileName = (key) => (FILES[key].repo ? "ds8__" : "") + FILES[key].path.replace(/\//g, "__");
async function modelDir(create = true) {
  try {
    return await (await navigator.storage.getDirectory()).getDirectoryHandle(DIR, { create });
  } catch {
    return null;
  }
}
async function stored(dir, key) {
  try {
    const f = await (await dir.getFileHandle(fileName(key))).getFile();
    return f.size > 0 ? f : null;
  } catch {
    return null;
  }
}

// Remove files left over from older Robin versions.
async function tidy() {
  const dir = await modelDir(false);
  if (!dir?.keys) return;
  const keep = new Set(Object.keys(FILES).map(fileName));
  for await (const name of dir.keys()) if (!keep.has(name) && !name.endsWith(".part")) await dir.removeEntry(name).catch(() => {});
}

export async function isDownloaded() {
  const dir = await modelDir(false);
  if (!dir) return false;
  for (const key of Object.keys(FILES)) if (!(await stored(dir, key))) return false;
  return true;
}

export async function deleteModel() {
  sessions = null;
  try {
    await (await navigator.storage.getDirectory()).removeEntry(DIR, { recursive: true });
  } catch {}
  if ("caches" in window) await caches.delete("robin-gpu-models-v1").catch(() => {});
}

// ---------------------------------------------------------------- download once, then read from this device
async function getFile(key, onBytes) {
  const dir = await modelDir();
  const have = dir && (await stored(dir, key));
  if (have) {
    onBytes(have.size, have.size);
    return have.arrayBuffer();
  }
  const res = await fetch(`${FILES[key].repo || REPO}/${FILES[key].path}`);
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${FILES[key].path}`);
  const total = Number(res.headers.get("content-length")) || FILES[key].mb * 2 ** 20;
  const reader = res.body.getReader();
  let got = 0;
  if (dir) {
    // Stream straight to disk so a 1.6 GB file never sits in memory twice.
    const part = await dir.getFileHandle(fileName(key) + ".part", { create: true });
    const w = await part.createWritable();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        await w.write(value);
        got += value.length;
        onBytes(got, total);
      }
      await w.close();
    } catch (e) {
      await w.abort?.().catch(() => {});
      throw e;
    }
    if (part.move) {
      await part.move(fileName(key));
      return (await (await dir.getFileHandle(fileName(key))).getFile()).arrayBuffer();
    }
    const data = await (await part.getFile()).arrayBuffer();
    const final = await (await dir.getFileHandle(fileName(key), { create: true })).createWritable();
    await final.write(data);
    await final.close();
    await dir.removeEntry(fileName(key) + ".part").catch(() => {});
    return data;
  }
  const parts = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onBytes(got, total);
  }
  return new Blob(parts).arrayBuffer();
}

// ---------------------------------------------------------------- CLIP tokenizer (byte-level BPE)
let tok = null;
function bytesToUnicode() {
  const bs = [];
  for (let i = 33; i <= 126; i++) bs.push(i);
  for (let i = 161; i <= 172; i++) bs.push(i);
  for (let i = 174; i <= 255; i++) bs.push(i);
  const cs = [...bs];
  let n = 0;
  for (let b = 0; b < 256; b++) if (!bs.includes(b)) { bs.push(b); cs.push(256 + n++); }
  const map = {};
  bs.forEach((b, i) => (map[b] = String.fromCharCode(cs[i])));
  return map;
}
function makeTokenizer(vocab, mergesTxt) {
  const ranks = new Map();
  // Same merge list as OpenAI CLIP / Hugging Face CLIPTokenizer (skip the "#version" header, 48,894 merges).
  mergesTxt.trim().split("\n").slice(1, 49152 - 256 - 2 + 1).forEach((l, i) => ranks.set(l.trim(), i));
  const byteMap = bytesToUnicode();
  const enc = new TextEncoder();
  const cache = new Map();
  const pat = /<\|startoftext\|>|<\|endoftext\|>|'s|'t|'re|'ve|'m|'ll|'d|[\p{L}]+|[\p{N}]|[^\s\p{L}\p{N}]+/giu;
  const bpe = (token) => {
    if (cache.has(token)) return cache.get(token);
    let word = [...token.slice(0, -1), token.slice(-1) + "</w>"];
    for (;;) {
      let best = null;
      let bestRank = Infinity;
      for (let i = 0; i < word.length - 1; i++) {
        const r = ranks.get(word[i] + " " + word[i + 1]);
        if (r !== undefined && r < bestRank) { bestRank = r; best = i; }
      }
      if (best === null) break;
      const a = word[best], b = word[best + 1];
      const out = [];
      for (let i = 0; i < word.length; i++) {
        if (i < word.length - 1 && word[i] === a && word[i + 1] === b) { out.push(a + b); i++; } else out.push(word[i]);
      }
      word = out;
      if (word.length === 1) break;
    }
    cache.set(token, word);
    return word;
  };
  const BOS = vocab["<|startoftext|>"], EOS = vocab["<|endoftext|>"];
  return (text, max = 77) => {
    const clean = text.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
    const ids = [BOS];
    for (const m of clean.matchAll(pat)) {
      const t = [...enc.encode(m[0])].map((b) => byteMap[b]).join("");
      for (const piece of bpe(t)) if (vocab[piece] !== undefined) ids.push(vocab[piece]);
    }
    const out = ids.slice(0, max - 1);
    out.push(EOS);
    while (out.length < max) out.push(EOS);
    return out;
  };
}
export { makeTokenizer as _makeTokenizer }; // for tests

// ---------------------------------------------------------------- LCM scheduler
const alphasCumprod = (() => {
  const a = new Float64Array(1000);
  const s0 = Math.sqrt(0.00085), s1 = Math.sqrt(0.012);
  let prod = 1;
  for (let i = 0; i < 1000; i++) {
    const beta = (s0 + ((s1 - s0) * i) / 999) ** 2;
    prod *= 1 - beta;
    a[i] = prod;
  }
  return a;
})();
export function lcmTimesteps(steps) {
  // Same spacing as diffusers' LCMScheduler: 50 original steps, evenly picked.
  const origin = Array.from({ length: 50 }, (_, i) => (i + 1) * 20 - 1).reverse();
  return Array.from({ length: steps }, (_, i) => origin[Math.floor((i * 50) / steps)]);
}
function guidanceEmbedding(w, dim = 256) {
  const half = dim / 2;
  const e = Math.log(10000) / (half - 1);
  const out = new Float32Array(dim);
  for (let i = 0; i < half; i++) {
    const v = w * 1000 * Math.exp(-e * i);
    out[i] = Math.sin(v);
    out[i + half] = Math.cos(v);
  }
  return out;
}
function randn(n, seed) {
  // Seeded Box-Muller so the same seed gives the same picture.
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) + 0.5) / 4294967296;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 2) {
    const r = Math.sqrt(-2 * Math.log(rnd())), t = 2 * Math.PI * rnd();
    out[i] = r * Math.cos(t);
    if (i + 1 < n) out[i + 1] = r * Math.sin(t);
  }
  return out;
}

// ---------------------------------------------------------------- loading
let ort = null;
let sessions = null;
let loading = null;

// Give the graphics memory back right away when the page closes or reloads.
addEventListener("pagehide", () => {
  if (!sessions) return;
  for (const k of ["text", "unet", "vae"]) sessions[k]?.release?.().catch?.(() => {});
  sessions = null;
});

export function load(onProgress = () => {}) {
  if (sessions) return Promise.resolve(sessions);
  if (loading) return loading;
  loading = (async () => {
    const support = await gpuSupport();
    if (!support.ok) throw new Error(support.why);
    try {
      await navigator.storage?.persist?.();
    } catch {}
    const totalMB = Object.values(FILES).reduce((a, f) => a + f.mb, 0);
    const done = {};
    const report = (key) => (got, total) => {
      done[key] = (got / total) * FILES[key].mb;
      const mb = Object.values(done).reduce((a, b) => a + b, 0);
      onProgress({ phase: "download", pct: Math.min(99, (mb / totalMB) * 100), text: `Getting the model: ${Math.round(mb)} / ${totalMB} MB (only the first time)` });
    };
    onProgress({ phase: "download", pct: 0, text: "Preparing…" });
    tidy().catch(() => {});
    ort = ort || (await import(ORT_URL));
    ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
    const [vocab, merges, text, unet, unetData, vae] = await Promise.all(
      ["vocab", "merges", "text", "unet", "unetData", "vae"].map((k) => getFile(k, report(k))),
    );
    tok = makeTokenizer(JSON.parse(new TextDecoder().decode(vocab)), new TextDecoder().decode(merges));
    onProgress({ phase: "load", pct: 99, text: "Loading the model onto your GPU…" });
    const opts = (ext) => ({ executionProviders: ["webgpu"], graphOptimizationLevel: "all", ...(ext ? { externalData: [{ path: "model.onnx_data", data: new Uint8Array(ext) }] } : {}) });
    const textS = await ort.InferenceSession.create(new Uint8Array(text), opts());
    const unetS = await ort.InferenceSession.create(new Uint8Array(unet), opts(unetData));
    const vaeS = await ort.InferenceSession.create(new Uint8Array(vae), opts());
    sessions = { text: textS, unet: unetS, vae: vaeS, gpu: support.gpu };
    return sessions;
  })();
  loading.catch(() => {}).finally(() => (loading = null));
  return loading;
}

// ---------------------------------------------------------------- tiled VAE decode
// The decoder takes exactly 64x64 latents (512 px). Bigger pictures are decoded as overlapping tiles and blended.
const TILE = 64, OVERLAP = 16;
const starts = (size) => {
  const out = [];
  for (let p = 0; p + TILE < size; p += TILE - OVERLAP) out.push(p);
  out.push(size - TILE);
  return [...new Set(out)];
};
async function decodeTiled(vae, lat, lh, lw, onTile) {
  const W = lw * 8, H = lh * 8, plane = W * H, P = TILE * 8, PP = P * P;
  const acc = new Float32Array(3 * plane), wsum = new Float32Array(plane);
  const ys = starts(lh), xs = starts(lw), ramp = OVERLAP * 8;
  const total = ys.length * xs.length;
  let k = 0;
  for (const y0 of ys) for (const x0 of xs) {
    const tile = new Float32Array(4 * TILE * TILE);
    for (let c = 0; c < 4; c++) for (let y = 0; y < TILE; y++) {
      const src = c * lh * lw + (y0 + y) * lw + x0;
      tile.set(lat.subarray(src, src + TILE), c * TILE * TILE + y * TILE);
    }
    const { image } = await vae.run({ latent: new ort.Tensor("float32", tile, [1, 4, TILE, TILE]) });
    const d = image.data;
    for (let y = 0; y < P; y++) {
      const gy = y0 * 8 + y;
      const wy = Math.min(1, y0 === 0 ? 1 : (y + 1) / ramp, y0 + TILE === lh ? 1 : (P - y) / ramp);
      for (let x = 0; x < P; x++) {
        const w = wy * Math.min(1, x0 === 0 ? 1 : (x + 1) / ramp, x0 + TILE === lw ? 1 : (P - x) / ramp);
        const gi = gy * W + x0 * 8 + x, ti = y * P + x;
        acc[gi] += d[ti] * w;
        acc[plane + gi] += d[PP + ti] * w;
        acc[2 * plane + gi] += d[2 * PP + ti] * w;
        wsum[gi] += w;
      }
    }
    image.dispose?.();
    onTile(++k, total);
  }
  for (let i = 0; i < plane; i++) {
    const w = wsum[i] || 1;
    acc[i] /= w; acc[plane + i] /= w; acc[2 * plane + i] /= w;
  }
  return acc;
}

// Gentle haze removal: stretch so the darkest and brightest 0.4% of pixels reach black and white (max 1.35x).
function autoLevels(rgba) {
  const hist = new Uint32Array(256);
  const n = rgba.length / 4;
  for (let i = 0; i < rgba.length; i += 4) hist[(rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8]++;
  const cut = n * 0.004;
  let lo = 0, hi = 255, acc = 0;
  while (lo < 255 && (acc += hist[lo]) < cut) lo++;
  acc = 0;
  while (hi > 0 && (acc += hist[hi]) < cut) hi--;
  if (hi - lo < 40) return;
  const gain = Math.min(1.35, 255 / (hi - lo));
  if (gain < 1.03) return;
  const mid = (lo + hi) / 2;
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = (rgba[i] - mid) * gain + mid;
    rgba[i + 1] = (rgba[i + 1] - mid) * gain + mid;
    rgba[i + 2] = (rgba[i + 2] - mid) * gain + mid;
  }
}

// ---------------------------------------------------------------- generate
// Returns { blob, width, height, seed, ms }.
export async function generate(opts) {
  try {
    return await generateOnce(opts);
  } catch (e) {
    console.warn("Robin GPU error:", e);
    if (/device.*lost|lost.*device|OrtRun|out of memory|mapAsync/i.test(String(e?.message || e))) {
      sessions = null; // the GPU reset; load again next time
      throw new Error("Your graphics card ran out of memory. Close other heavy apps or games (and other AI tools), then try again or pick a smaller size.");
    }
    throw e;
  }
}

// Steers away from what UGC ads never want. Applied with a light classifier-free guidance pass on top of LCM.
export const DEFAULT_NEGATIVE = "nsfw, nude, naked, cleavage, revealing clothes, lingerie, bikini, sexy, suggestive, cartoon, 3d render, cgi, airbrushed, plastic skin, deformed, extra fingers, blurry, watermark, text";

async function generateOnce({ prompt, aspect = "9:16", steps = 4, guidance = 8, seed, negative = DEFAULT_NEGATIVE, cfg = 1.8, onProgress = () => {} }) {
  const s = await load(onProgress);
  const t0 = performance.now();
  const [W, H] = GPU_SIZES[aspect] || GPU_SIZES["9:16"];
  seed = seed ?? Math.floor(Math.random() * 2 ** 31);

  const T = {};
  let tm = performance.now();
  const lap = (k) => { const n = performance.now(); T[k] = Math.round(n - tm); tm = n; };
  onProgress({ phase: "run", pct: 2, text: "Reading your prompt…" });
  const ids = tok(prompt);
  const { last_hidden_state: emb } = await s.text.run({ input_ids: new ort.Tensor("int32", Int32Array.from(ids), [1, 77]) });
  const useNeg = negative && cfg > 1;
  const negEmb = useNeg ? (await s.text.run({ input_ids: new ort.Tensor("int32", Int32Array.from(tok(negative)), [1, 77]) })).last_hidden_state : null;

  lap("text");
  const lh = H / 8, lw = W / 8, n = 4 * lh * lw;
  let latents = randn(n, seed);
  const wEmb = new ort.Tensor("float32", guidanceEmbedding(guidance - 1), [1, 256]);
  const ts = lcmTimesteps(steps);
  let denoised = latents;
  for (let i = 0; i < ts.length; i++) {
    onProgress({ phase: "run", pct: 5 + (i / ts.length) * 80, text: `Painting on your GPU: step ${i + 1} of ${ts.length}` });
    const t = ts[i];
    const { out_sample } = await s.unet.run({
      sample: new ort.Tensor("float32", latents, [1, 4, lh, lw]),
      timestep: new ort.Tensor("float32", Float32Array.from([t]), [1]),
      encoder_hidden_states: emb,
      timestep_cond: wEmb,
    });
    let eps = out_sample.data;
    if (useNeg) {
      const neg = await s.unet.run({
        sample: new ort.Tensor("float32", latents, [1, 4, lh, lw]),
        timestep: new ort.Tensor("float32", Float32Array.from([t]), [1]),
        encoder_hidden_states: negEmb,
        timestep_cond: wEmb,
      });
      const en = neg.out_sample.data, mixed = new Float32Array(n);
      for (let j = 0; j < n; j++) mixed[j] = en[j] + cfg * (eps[j] - en[j]);
      neg.out_sample.dispose?.();
      eps = mixed;
    }
    const aT = alphasCumprod[t];
    const prevT = i + 1 < ts.length ? ts[i + 1] : -1;
    const aPrev = prevT >= 0 ? alphasCumprod[prevT] : 1;
    const st = t * 10, sd2 = 0.25;
    const cSkip = sd2 / (st * st + sd2), cOut = st / Math.sqrt(st * st + sd2);
    const sa = Math.sqrt(aT), sb = Math.sqrt(1 - aT);
    denoised = new Float32Array(n);
    for (let j = 0; j < n; j++) denoised[j] = cOut * ((latents[j] - sb * eps[j]) / sa) + cSkip * latents[j];
    if (prevT >= 0) {
      const noise = randn(n, seed + 7919 * (i + 1));
      const pa = Math.sqrt(aPrev), pb = Math.sqrt(1 - aPrev);
      latents = new Float32Array(n);
      for (let j = 0; j < n; j++) latents[j] = pa * denoised[j] + pb * noise[j];
    }
    out_sample.dispose?.();
  }

  lap("unet");
  onProgress({ phase: "run", pct: 88, text: "Developing the picture…" });
  // (this decoder divides by the 0.18215 latent scale itself)
  const px = await decodeTiled(s.vae, denoised, lh, lw, (k, of) => onProgress({ phase: "run", pct: 88 + (k / of) * 10, text: `Developing the picture (${k}/${of})…` }));
  const plane = W * H;
  const rgba = new Uint8ClampedArray(plane * 4);
  for (let p = 0; p < plane; p++) {
    rgba[p * 4] = (px[p] / 2 + 0.5) * 255;
    rgba[p * 4 + 1] = (px[plane + p] / 2 + 0.5) * 255;
    rgba[p * 4 + 2] = (px[2 * plane + p] / 2 + 0.5) * 255;
    rgba[p * 4 + 3] = 255;
  }
  emb.dispose?.();
  negEmb?.dispose?.();
  lap("vae");
  autoLevels(rgba);
  const canvas = new OffscreenCanvas(W, H);
  canvas.getContext("2d").putImageData(new ImageData(rgba, W, H), 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  onProgress({ phase: "done", pct: 100, text: "Done" });
  return { blob, width: W, height: H, seed, ms: Math.round(performance.now() - t0), timings: T };
}
