// Replicate: run any public model by "owner/name".
import { key, fetchJson, fetchBuffer, sleep, dataUri } from "../lib/util.js";

const auth = () => ({ authorization: `Bearer ${key("replicate")}`, "content-type": "application/json" });

export async function run(model, input, onProgress = () => {}) {
  let p = await fetchJson(
    `https://api.replicate.com/v1/models/${model}/predictions`,
    { method: "POST", headers: { ...auth(), prefer: "wait=30" }, body: JSON.stringify({ input }) },
    "Replicate",
  );
  const started = Date.now();
  while (["starting", "processing"].includes(p.status)) {
    await sleep(4000);
    p = await fetchJson(p.urls.get, { headers: auth() }, "Replicate status");
    const secs = Math.round((Date.now() - started) / 1000);
    onProgress(Math.min(90, 5 + secs / 3), `Replicate: ${p.status} ${secs}s`);
    if (Date.now() - started > 20 * 60 * 1000) throw new Error("Replicate timed out.");
  }
  if (p.status !== "succeeded") throw new Error(`Replicate failed: ${p.error || p.status}`);
  const out = Array.isArray(p.output) ? p.output : [p.output];
  return Promise.all(out.filter((u) => typeof u === "string").map((u) => fetchBuffer(u)));
}

const ratio = (a) => (["16:9", "9:16", "1:1", "4:5", "3:4"].includes(a) ? a : "9:16");

export async function image({ model, prompt, aspect, refs = [], onProgress }) {
  const input = { prompt, aspect_ratio: ratio(aspect), output_format: "png" };
  if (refs[0]) input.image_prompt = dataUri(refs[0]);
  return run(model, input, onProgress);
}

export async function video({ model, prompt, aspect, duration = 5, image, onProgress }) {
  const input = { prompt, aspect_ratio: ratio(aspect), duration };
  if (image) input.start_image = dataUri(image);
  const [file] = await run(model, input, onProgress);
  return file;
}

export async function test() {
  const res = await fetchJson("https://api.replicate.com/v1/account", { headers: auth() }, "Replicate");
  return `OK - signed in as ${res.username}`;
}
