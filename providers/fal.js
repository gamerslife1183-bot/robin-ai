// fal.ai queue API: one key unlocks Kling, Seedance, Wan, Hailuo, FLUX, Seedream, lip-sync and avatar models.
import { key, fetchJson, fetchBuffer, sleep, dataUri } from "../lib/util.js";
import { findModel } from "../lib/models.js";

const auth = () => ({ authorization: `Key ${key("fal")}`, "content-type": "application/json" });

export async function run(endpoint, input, onProgress = () => {}, label = "fal") {
  const sub = await fetchJson(`https://queue.fal.run/${endpoint}`, { method: "POST", headers: auth(), body: JSON.stringify(input) }, label);
  const statusUrl = sub.status_url || `https://queue.fal.run/${endpoint}/requests/${sub.request_id}/status`;
  const responseUrl = sub.response_url || `https://queue.fal.run/${endpoint}/requests/${sub.request_id}`;
  const started = Date.now();
  for (;;) {
    await sleep(4000);
    const st = await fetchJson(statusUrl, { headers: auth() }, `${label} status`);
    const secs = Math.round((Date.now() - started) / 1000);
    if (st.status === "COMPLETED") break;
    if (st.status === "FAILED" || st.status === "ERROR") throw new Error(`${label} failed: ${st.error || JSON.stringify(st).slice(0, 300)}`);
    onProgress(Math.min(90, 5 + secs / 3), `${label}: ${st.status === "IN_QUEUE" ? `queued (#${st.queue_position ?? "?"})` : "generating"} ${secs}s`);
    if (Date.now() - started > 20 * 60 * 1000) throw new Error(`${label} timed out after 20 minutes.`);
  }
  return fetchJson(responseUrl, { headers: auth() }, `${label} result`);
}

// Small files go inline as data URIs; big ones (videos) are uploaded to fal storage first.
export async function fileUrl(m) {
  if (m.base64.length < 3_000_000) return dataUri(m);
  try {
    const init = await fetchJson(
      "https://rest.alpha.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3",
      { method: "POST", headers: auth(), body: JSON.stringify({ content_type: m.mime, file_name: m.file || `upload.${m.mime.split("/")[1]}` }) },
      "fal upload",
    );
    const put = await fetch(init.upload_url, { method: "PUT", headers: { "content-type": m.mime }, body: Buffer.from(m.base64, "base64") });
    if (!put.ok) throw new Error(`upload ${put.status}`);
    return init.file_url;
  } catch {
    return dataUri(m);
  }
}

// Run any fal endpoint whose output is an image/video/audio file.
export async function generic(endpoint, input, kind = "video", onProgress, label = "fal") {
  const res = await run(endpoint, input, onProgress, label);
  if (kind === "audio") {
    const u = res.audio?.url || res.audio_file?.url || res.audio || res.url;
    if (!u) throw new Error(`fal returned no audio: ${JSON.stringify(res).slice(0, 300)}`);
    return fetchBuffer(typeof u === "string" ? u : u.url);
  }
  const [file] = await collect(res, kind);
  return file;
}

async function collect(result, kind) {
  const urls = [];
  if (kind === "image") (result.images || (result.image ? [result.image] : [])).forEach((i) => urls.push(i.url || i));
  else if (result.video) urls.push(result.video.url || result.video);
  else if (result.videos) result.videos.forEach((v) => urls.push(v.url || v));
  if (!urls.length) throw new Error(`fal returned no ${kind}: ${JSON.stringify(result).slice(0, 300)}`);
  return Promise.all(urls.map((u) => (u.startsWith("data:") ? { buffer: Buffer.from(u.split(",")[1], "base64"), mime: u.slice(5, u.indexOf(";")) } : fetchBuffer(u))));
}

export async function image({ model, prompt, aspect = "9:16", refs = [], n = 1, onProgress }) {
  const preset = findModel("image", `fal:${model}`);
  let endpoint = model;
  const input = { prompt, num_images: n, aspect_ratio: aspect };
  if (refs.length) {
    if (preset?.editEndpoint) endpoint = preset.editEndpoint;
    input.image_url = dataUri(refs[0]);
    input.image_urls = refs.map(dataUri);
  }
  return collect(await run(endpoint, input, onProgress, "fal image"), "image");
}

export async function video({ model, prompt, aspect = "9:16", duration = 5, image, lastFrame, onProgress }) {
  const preset = findModel("video", `fal:${model}`);
  const endpoint = image ? preset?.i2vEndpoint || model : preset?.t2v || model;
  const input = { prompt, aspect_ratio: aspect, duration: String(duration) };
  if (image) input.image_url = await fileUrl(image);
  // End frame: Kling calls it tail_image_url, Seedance/Wan/Hailuo end_image_url.
  if (image && lastFrame) input[/kling/.test(endpoint) ? "tail_image_url" : "end_image_url"] = await fileUrl(lastFrame);
  const [file] = await collect(await run(endpoint, input, onProgress, "fal video"), "video");
  return file;
}

// Talking avatar / lip sync. image-mode: image + audio → video. video-mode: video + audio → re-synced video.
export async function lipsync({ model, image, video: vid, audio, prompt, onProgress }) {
  const input = { audio_url: await fileUrl(audio) };
  if (image) input.image_url = await fileUrl(image);
  if (vid) input.video_url = await fileUrl(vid);
  if (prompt) input.prompt = prompt;
  const [file] = await collect(await run(model, input, onProgress, "fal lip-sync"), "video");
  return file;
}

export async function test() {
  // A cheap authenticated call: fetch status of a non-existent request; 401 means bad key.
  const res = await fetch("https://queue.fal.run/fal-ai/flux/dev/requests/00000000-0000-0000-0000-000000000000/status", { headers: auth() });
  if (res.status === 401 || res.status === 403) throw new Error("fal: key rejected");
  return "OK - key accepted";
}
