import { getConfig } from "./store.js";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function key(name) {
  const k = getConfig().keys[name];
  if (!k) throw new Error(`No ${name} API key set. Add it in Settings → Connections.`);
  return k;
}

export async function fetchJson(url, opts = {}, label = "request") {
  const res = await fetch(url, opts);
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }
  if (!res.ok) {
    const msg =
      body?.error?.message || body?.error?.error?.message || body?.detail?.[0]?.msg || body?.detail || body?.message || body?.raw || res.statusText;
    const err = new Error(`${label} failed (${res.status}): ${typeof msg === "string" ? msg.slice(0, 500) : JSON.stringify(msg).slice(0, 500)}`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

export async function fetchBuffer(url, opts = {}, label = "download") {
  const res = await fetch(url, { redirect: "follow", ...opts });
  if (!res.ok) throw new Error(`${label} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const mime = (res.headers.get("content-type") || "application/octet-stream").split(";")[0];
  return { buffer: Buffer.from(await res.arrayBuffer()), mime };
}

export const dataUri = (m) => `data:${m.mime};base64,${m.base64}`;

export function parseDataUri(s) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(s || "");
  if (!m) return null;
  return { mime: m[1], base64: m[2], buffer: Buffer.from(m[2], "base64") };
}

// Pull a JSON object/array out of a model reply (handles ```json fences and stray prose).
export function extractJson(text) {
  if (!text) return null;
  const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const candidate = fence ? fence[1] : text;
  const start = candidate.search(/[[{]/);
  if (start < 0) return null;
  const open = candidate[start];
  const close = open === "{" ? "}" : "]";
  const end = candidate.lastIndexOf(close);
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

export const ASPECTS = {
  "9:16": { w: 720, h: 1280, openaiImage: "1024x1536", sora: "720x1280" },
  "16:9": { w: 1280, h: 720, openaiImage: "1536x1024", sora: "1280x720" },
  "1:1": { w: 1024, h: 1024, openaiImage: "1024x1024", sora: "720x1280" },
  "4:5": { w: 896, h: 1120, openaiImage: "1024x1536", sora: "720x1280" },
  "3:4": { w: 896, h: 1184, openaiImage: "1024x1536", sora: "720x1280" },
};
