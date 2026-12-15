// OpenAI: GPT text/vision, GPT Image (generate + edit), Sora 2 (video), TTS.
import { key, fetchJson, fetchBuffer, sleep, ASPECTS, dataUri } from "../lib/util.js";

const BASE = "https://api.openai.com/v1";
const auth = () => ({ authorization: `Bearer ${key("openai")}` });

export async function text({ model = "gpt-5", system, prompt, media = [] }) {
  const content = [
    ...media.filter((m) => m.mime.startsWith("image/")).map((m) => ({ type: "image_url", image_url: { url: dataUri(m) } })),
    { type: "text", text: prompt },
  ];
  const res = await fetchJson(
    `${BASE}/chat/completions`,
    {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ model, messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content }] }),
    },
    "OpenAI",
  );
  return res.choices?.[0]?.message?.content?.trim() || "";
}

export async function image({ model = "gpt-image-1", prompt, aspect = "9:16", refs = [], n = 1 }) {
  const size = ASPECTS[aspect]?.openaiImage || "1024x1536";
  let res;
  if (refs.length) {
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", prompt);
    form.append("size", size);
    form.append("n", String(n));
    refs.forEach((r, i) => form.append("image[]", new Blob([Buffer.from(r.base64, "base64")], { type: r.mime }), `ref${i}.${r.mime.split("/")[1] || "png"}`));
    res = await fetchJson(`${BASE}/images/edits`, { method: "POST", headers: auth(), body: form }, "GPT Image edit");
  } else {
    res = await fetchJson(
      `${BASE}/images/generations`,
      { method: "POST", headers: { ...auth(), "content-type": "application/json" }, body: JSON.stringify({ model, prompt, size, n }) },
      "GPT Image",
    );
  }
  const out = [];
  for (const d of res.data || []) {
    if (d.b64_json) out.push({ buffer: Buffer.from(d.b64_json, "base64"), mime: "image/png" });
    else if (d.url) out.push(await fetchBuffer(d.url));
  }
  if (!out.length) throw new Error("OpenAI returned no images.");
  return out;
}

export async function video({ model = "sora-2", prompt, aspect = "9:16", duration = 8, image, onProgress = () => {} }) {
  const size = ASPECTS[aspect]?.sora || "720x1280";
  const seconds = [4, 8, 12].reduce((a, b) => (Math.abs(b - duration) < Math.abs(a - duration) ? b : a), 8);
  const form = new FormData();
  form.append("model", model);
  form.append("prompt", prompt);
  form.append("seconds", String(seconds));
  form.append("size", size);
  if (image) form.append("input_reference", new Blob([Buffer.from(image.base64, "base64")], { type: image.mime }), `ref.${image.mime.split("/")[1] || "png"}`);

  let job = await fetchJson(`${BASE}/videos`, { method: "POST", headers: auth(), body: form }, "Sora");
  const started = Date.now();
  while (job.status === "queued" || job.status === "in_progress") {
    await sleep(8000);
    job = await fetchJson(`${BASE}/videos/${job.id}`, { headers: auth() }, "Sora status");
    onProgress(Math.min(92, job.progress ?? 10), `Sora: ${job.status} ${job.progress ?? ""}%`);
    if (Date.now() - started > 20 * 60 * 1000) throw new Error("Sora timed out after 20 minutes.");
  }
  if (job.status !== "completed") throw new Error(`Sora failed: ${job.error?.message || job.status}`);
  onProgress(95, "Downloading video…");
  const file = await fetchBuffer(`${BASE}/videos/${job.id}/content`, { headers: auth() }, "Sora download");
  return { buffer: file.buffer, mime: "video/mp4" };
}

export async function tts({ model = "gpt-4o-mini-tts", voice = "alloy", text: input, instructions }) {
  const res = await fetch(`${BASE}/audio/speech`, {
    method: "POST",
    headers: { ...auth(), "content-type": "application/json" },
    body: JSON.stringify({ model, voice, input, response_format: "mp3", ...(instructions ? { instructions } : {}) }),
  });
  if (!res.ok) throw new Error(`OpenAI TTS failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return { buffer: Buffer.from(await res.arrayBuffer()), mime: "audio/mpeg" };
}

export async function test() {
  const res = await fetchJson(`${BASE}/models`, { headers: auth() }, "OpenAI");
  return `OK - ${res.data?.length ?? 0} models visible`;
}

// Speech-to-text with timestamps (for captions and dubbing).
export async function transcribe({ media }) {
  const form = new FormData();
  form.append("model", "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "segment");
  form.append("file", new Blob([Buffer.from(media.base64, "base64")], { type: media.mime }), media.file || `audio.${media.mime.split("/")[1]}`);
  const res = await fetchJson(`${BASE}/audio/transcriptions`, { method: "POST", headers: auth(), body: form }, "OpenAI transcription");
  return { text: res.text, language: res.language, segments: (res.segments || []).map((s) => ({ start: s.start, end: s.end, text: s.text.trim() })) };
}
