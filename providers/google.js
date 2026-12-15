// Google Gemini API: Gemini (text + vision + video understanding), Nano Banana / Imagen (images), Veo (video).
// With a Vertex AI API key (express mode) Gemini models - text and Nano Banana images - go through Vertex AI
// instead. Google's Vertex API keys only cover Gemini models, so Imagen and Veo keep using the AI Studio key.
import { key, fetchJson as rawFetchJson, fetchBuffer, sleep } from "../lib/util.js";
import { getConfig } from "../lib/store.js";

// Google's key errors are terse; add what to do about the common ones.
const KEY_HELP = {
  ACCESS_DENIED: "Google refused this key for the Gemini API. Usually: (1) the key was made with a work/school Google account whose admin has turned off the Gemini API / Google AI Studio - make a key with a personal Gmail account at aistudio.google.com/apikey, or ask the admin to allow it; or (2) the key was made in Google Cloud Console with API restrictions - edit the key and allow \"Generative Language API\" (or remove the restriction).",
  API_KEY_SERVICE_BLOCKED: "This key is restricted to other Google APIs. In Google Cloud Console → Credentials, edit the key and allow \"Generative Language API\", or make a new key at aistudio.google.com/apikey.",
  SERVICE_DISABLED: "The Gemini API is turned off in this key's Google Cloud project. Enable \"Generative Language API\" for the project, or make a new key at aistudio.google.com/apikey.",
  API_KEY_INVALID: "Google says this key is not valid. Copy it again from aistudio.google.com/apikey (it starts with AIza) and paste it without spaces.",
};
const VERTEX_HELP = {
  ACCESS_DENIED: "Vertex AI refused this key. Check that it is a Vertex AI API key (Google Cloud console → Vertex AI → API keys, or express mode) and that the Vertex AI API is turned on for its project.",
  API_KEY_SERVICE_BLOCKED: "This key is restricted to other Google APIs. In Google Cloud console → Credentials, edit the key and allow \"Vertex AI API\".",
  SERVICE_DISABLED: "The Vertex AI API is turned off in this key's Google Cloud project. Enable \"Vertex AI API\" for the project and try again in a minute.",
  API_KEY_INVALID: "Google says this Vertex key is not valid. Copy it again and paste it without spaces.",
};
async function fetchJson(url, opts, label) {
  try {
    return await rawFetchJson(url, opts, label);
  } catch (e) {
    const reason = (e.body?.error?.details || []).find((d) => d.reason)?.reason;
    const help = label.includes("Vertex") ? VERTEX_HELP : KEY_HELP;
    if (help[reason]) e.message = `${label} failed (${e.status} ${reason}): ${help[reason]}`;
    else if (label.includes("Vertex") && e.status === 404) e.message = `${label} failed (404): this model isn't available on Vertex AI with an API key. Pick another Gemini model, or remove the Vertex key to use the AI Studio key for it.`;
    throw e;
  }
}

const BASE = "https://generativelanguage.googleapis.com/v1beta";
// Vertex AI express mode: global endpoint, no project in the path. ROBIN_VERTEX_URL is for tests only.
const VERTEX = process.env.ROBIN_VERTEX_URL || "https://aiplatform.googleapis.com/v1/publishers/google";
const keyOf = (name) => getConfig().keys?.[name] || "";
const headers = () => ({ "content-type": "application/json", "x-goog-api-key": key("google") });
// Where a call to this model goes: Vertex (Gemini models, when a Vertex key is set) or the Gemini API.
function target(model, label) {
  if (model.startsWith("gemini") && keyOf("vertex")) return { base: VERTEX, hdrs: { "content-type": "application/json", "x-goog-api-key": keyOf("vertex") }, label: `${label} (Vertex AI)` };
  if (!keyOf("google") && keyOf("vertex")) throw new Error(`${label}: ${model} can't run on a Vertex AI API key (those only cover Gemini models). Add a Google AI Studio key in Settings → Connections for Imagen and Veo.`);
  return { base: BASE, hdrs: headers(), label };
}

function parts(prompt, media = [], youtube) {
  const p = [];
  if (youtube) p.push({ file_data: { file_uri: youtube } });
  for (const m of media) p.push({ inline_data: { mime_type: m.mime, data: m.base64 } });
  p.push({ text: prompt });
  return p;
}

export async function text({ model = "gemini-2.5-flash", system, prompt, media = [], youtube, json = false }) {
  const inlineBytes = media.reduce((n, m) => n + m.base64.length * 0.75, 0);
  if (inlineBytes > 19 * 1024 * 1024) throw new Error("Gemini: file too large for inline upload (max ~19 MB). Trim or compress the video first.");
  const body = {
    contents: [{ role: "user", parts: parts(prompt, media, youtube) }],
    ...(system ? { system_instruction: { parts: [{ text: system }] } } : {}),
    ...(json ? { generationConfig: { responseMimeType: "application/json" } } : {}),
  };
  const t = target(model, "Gemini");
  const res = await fetchJson(`${t.base}/models/${model}:generateContent`, { method: "POST", headers: t.hdrs, body: JSON.stringify(body) }, t.label);
  const cand = res.candidates?.[0];
  if (!cand) throw new Error(`Gemini returned no answer${res.promptFeedback?.blockReason ? ` (blocked: ${res.promptFeedback.blockReason})` : ""}.`);
  return (cand.content?.parts || []).map((p) => p.text || "").join("").trim();
}

export async function image({ model, prompt, aspect = "9:16", refs = [], n = 1 }) {
  if (model.startsWith("imagen")) {
    target(model, "Imagen"); // clear message when only a Vertex key is set
    const res = await fetchJson(
      `${BASE}/models/${model}:predict`,
      {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          instances: [{ prompt }],
          parameters: { sampleCount: Math.min(n, 4), aspectRatio: ["1:1", "9:16", "16:9", "3:4", "4:3"].includes(aspect) ? aspect : "9:16" },
        }),
      },
      "Imagen",
    );
    const out = (res.predictions || []).filter((p) => p.bytesBase64Encoded).map((p) => ({ buffer: Buffer.from(p.bytesBase64Encoded, "base64"), mime: p.mimeType || "image/png" }));
    if (!out.length) throw new Error("Imagen returned no images (the prompt may have been filtered).");
    return out;
  }

  // Gemini image models (Nano Banana): text + optional reference images → image.
  const results = [];
  for (let i = 0; i < n; i++) {
    const body = {
      contents: [{ role: "user", parts: parts(prompt, refs) }],
      generationConfig: { responseModalities: ["IMAGE", "TEXT"], imageConfig: { aspectRatio: aspect } },
    };
    const t = target(model, "Nano Banana");
    const res = await fetchJson(`${t.base}/models/${model}:generateContent`, { method: "POST", headers: t.hdrs, body: JSON.stringify(body) }, t.label);
    const ps = res.candidates?.[0]?.content?.parts || [];
    const img = ps.find((p) => p.inlineData || p.inline_data);
    if (!img) {
      const said = ps.map((p) => p.text).filter(Boolean).join(" ");
      throw new Error(`Gemini returned no image${said ? `: ${said.slice(0, 300)}` : res.promptFeedback?.blockReason ? ` (blocked: ${res.promptFeedback.blockReason})` : ""}`);
    }
    const d = img.inlineData || img.inline_data;
    results.push({ buffer: Buffer.from(d.data, "base64"), mime: d.mimeType || d.mime_type || "image/png" });
  }
  return results;
}

export async function video({ model, prompt, aspect = "9:16", image, lastFrame, negative, onProgress = () => {} }) {
  target(model, "Veo"); // clear message when only a Vertex key is set
  const instance = { prompt };
  if (image) instance.image = { bytesBase64Encoded: image.base64, mimeType: image.mime };
  if (lastFrame) instance.lastFrame = { bytesBase64Encoded: lastFrame.base64, mimeType: lastFrame.mime };
  const parameters = { aspectRatio: aspect === "16:9" ? "16:9" : "9:16" };
  if (negative) parameters.negativePrompt = negative;

  const op = await fetchJson(
    `${BASE}/models/${model}:predictLongRunning`,
    { method: "POST", headers: headers(), body: JSON.stringify({ instances: [instance], parameters }) },
    "Veo",
  );
  onProgress(5, "Veo is rendering…");
  const started = Date.now();
  let status = op;
  while (!status.done) {
    await sleep(8000);
    status = await fetchJson(`${BASE}/${op.name}`, { headers: headers() }, "Veo status");
    const secs = Math.round((Date.now() - started) / 1000);
    onProgress(Math.min(90, 5 + secs / 2), `Veo is rendering… ${secs}s`);
    if (Date.now() - started > 15 * 60 * 1000) throw new Error("Veo timed out after 15 minutes.");
  }
  if (status.error) throw new Error(`Veo failed: ${status.error.message}`);
  const resp = status.response?.generateVideoResponse || status.response;
  const sample = resp?.generatedSamples?.[0] || resp?.generatedVideos?.[0];
  const uri = sample?.video?.uri;
  if (!uri) {
    const reasons = resp?.raiMediaFilteredReasons?.join("; ");
    throw new Error(`Veo returned no video${reasons ? ` (filtered: ${reasons})` : ""}.`);
  }
  onProgress(95, "Downloading video…");
  const file = await fetchBuffer(uri, { headers: { "x-goog-api-key": key("google") } }, "Veo download");
  return { buffer: file.buffer, mime: file.mime.startsWith("video/") ? file.mime : "video/mp4" };
}

export async function test() {
  const res = await fetchJson(`${BASE}/models?pageSize=5`, { headers: headers() }, "Google");
  return `OK - ${res.models?.length ?? 0}+ models visible`;
}

// Settings → Test for the Vertex key: a tiny Gemini call (a fraction of a cent).
export async function testVertex() {
  if (!keyOf("vertex")) throw new Error("No Vertex AI key set.");
  const body = { contents: [{ role: "user", parts: [{ text: "Reply with: OK" }] }], generationConfig: { maxOutputTokens: 8 } };
  let last;
  for (const model of ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-3.5-flash-lite"]) {
    try {
      const res = await fetchJson(`${VERTEX}/models/${model}:generateContent`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": keyOf("vertex") }, body: JSON.stringify(body) }, "Vertex AI");
      return res.candidates ? `OK - Vertex AI answered (${model})` : "Vertex AI answered, but with no text";
    } catch (e) {
      last = e;
      if (e.status !== 404) throw e; // only a missing model is worth trying the next one
    }
  }
  throw last;
}
