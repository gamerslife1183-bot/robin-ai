// Google Gemini API: Gemini (text + vision + video understanding), Nano Banana / Imagen (images), Veo (video).
import { key, fetchJson as rawFetchJson, fetchBuffer, sleep } from "../lib/util.js";

// Google's key errors are terse; add what to do about the common ones.
const KEY_HELP = {
  ACCESS_DENIED: "Google refused this key for the Gemini API. Usually: (1) the key was made with a work/school Google account whose admin has turned off the Gemini API / Google AI Studio - make a key with a personal Gmail account at aistudio.google.com/apikey, or ask the admin to allow it; or (2) the key was made in Google Cloud Console with API restrictions - edit the key and allow \"Generative Language API\" (or remove the restriction).",
  API_KEY_SERVICE_BLOCKED: "This key is restricted to other Google APIs. In Google Cloud Console → Credentials, edit the key and allow \"Generative Language API\", or make a new key at aistudio.google.com/apikey.",
  SERVICE_DISABLED: "The Gemini API is turned off in this key's Google Cloud project. Enable \"Generative Language API\" for the project, or make a new key at aistudio.google.com/apikey.",
  API_KEY_INVALID: "Google says this key is not valid. Copy it again from aistudio.google.com/apikey (it starts with AIza) and paste it without spaces.",
};
async function fetchJson(url, opts, label) {
  try {
    return await rawFetchJson(url, opts, label);
  } catch (e) {
    const reason = (e.body?.error?.details || []).find((d) => d.reason)?.reason;
    if (KEY_HELP[reason]) e.message = `${label} failed (${e.status} ${reason}): ${KEY_HELP[reason]}`;
    throw e;
  }
}

const BASE = "https://generativelanguage.googleapis.com/v1beta";
const headers = () => ({ "content-type": "application/json", "x-goog-api-key": key("google") });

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
  const res = await fetchJson(`${BASE}/models/${model}:generateContent`, { method: "POST", headers: headers(), body: JSON.stringify(body) }, "Gemini");
  const cand = res.candidates?.[0];
  if (!cand) throw new Error(`Gemini returned no answer${res.promptFeedback?.blockReason ? ` (blocked: ${res.promptFeedback.blockReason})` : ""}.`);
  return (cand.content?.parts || []).map((p) => p.text || "").join("").trim();
}

export async function image({ model, prompt, aspect = "9:16", refs = [], n = 1 }) {
  if (model.startsWith("imagen")) {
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
    const res = await fetchJson(`${BASE}/models/${model}:generateContent`, { method: "POST", headers: headers(), body: JSON.stringify(body) }, "Nano Banana");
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
