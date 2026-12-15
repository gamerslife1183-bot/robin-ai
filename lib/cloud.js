// Optional Firebase (Firestore) backup for Robin's data files.
//
// Robin keeps working from the JSON files in data/ (fast, works offline). When a Firebase
// service-account key is present, this module:
//   - on start, restores any file that is newer in Firestore (or missing on this computer),
//     before the rest of Robin reads them;
//   - after that, uploads each file a few seconds after it changes.
// Images and videos (data/media) are not uploaded.
//
// Key file: ROBIN_FIREBASE_KEY=path\to\key.json, or any service-account .json in ~/.robin/.
// It is read only by this module and never sent anywhere except Google's sign-in endpoint
// (as a signed token, not the key itself). Turn off with ROBIN_FIREBASE=off.
//
// Firestore layout: collection "robin_files", one doc per file ({updatedAt, chunks, bytes})
// plus doc "<file>~<n>" for each chunk of the file's text.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, "data");
export const KEY_DIR = path.join(os.homedir(), ".robin");
const FILES = ["users.json", "secret.json", "config.json", "db.json"];
const COLLECTION = "robin_files";
const CHUNK = 300_000; // characters; at most ~900 KB of UTF-8, under Firestore's 1 MiB per document
const DEBOUNCE_MS = 3000;

export const cloud = { enabled: false, project: "", keyFile: "", restored: [], lastSync: 0, lastError: "", pending: false };

function findKey() {
  if (process.env.ROBIN_FIREBASE === "off") return null;
  const candidates = [];
  if (process.env.ROBIN_FIREBASE_KEY) candidates.push(path.resolve(process.env.ROBIN_FIREBASE_KEY));
  try {
    for (const f of fs.readdirSync(KEY_DIR).sort()) if (f.toLowerCase().endsWith(".json")) candidates.push(path.join(KEY_DIR, f));
  } catch {}
  for (const file of candidates) {
    try {
      const k = JSON.parse(fs.readFileSync(file, "utf8"));
      if (k.type === "service_account" && k.client_email && k.private_key && k.project_id) return { key: k, file };
    } catch {}
  }
  return null;
}

let sa = null;
let token = { value: "", exp: 0 };

async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (token.value && token.exp - 60 > now) return token.value;
  const aud = sa.token_uri || "https://oauth2.googleapis.com/token";
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/datastore", aud, iat: now, exp: now + 3600 })}`;
  const sig = crypto.sign("RSA-SHA256", Buffer.from(unsigned), sa.private_key).toString("base64url");
  const r = await fetch(aud, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Google sign-in for Firebase failed (${r.status}): ${j.error_description || j.error || "no token"}`);
  token = { value: j.access_token, exp: now + (j.expires_in || 3600) };
  return token.value;
}

const base = () => `projects/${sa.project_id}/databases/(default)/documents`;
const docName = (id) => `${base()}/${COLLECTION}/${encodeURIComponent(id)}`;

async function firestore(method, suffix, body) {
  const r = await fetch(`${process.env.ROBIN_FIRESTORE_URL || "https://firestore.googleapis.com"}/v1/${base()}${suffix}`, { // the env var is only for tests
    method,
    headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (Array.isArray(j) ? j[0]?.error?.message : j.error?.message) || r.statusText;
    const e = new Error(`Firestore ${r.status}: ${msg}`);
    e.status = r.status;
    throw e;
  }
  return j;
}

async function getDocs(ids) {
  const res = await firestore("POST", ":batchGet", { documents: ids.map(docName) });
  const out = {};
  for (const item of res) {
    if (!item.found) continue;
    const id = decodeURIComponent(item.found.name.split("/").pop());
    out[id] = item.found.fields || {};
  }
  return out;
}

const num = (f) => Number(f?.integerValue ?? f?.doubleValue ?? 0);

async function download(name, meta) {
  const n = num(meta.chunks);
  const ids = Array.from({ length: n }, (_, i) => `${name}~${i}`);
  const parts = ids.length ? await getDocs(ids) : {};
  let text = "";
  for (const id of ids) {
    if (!parts[id]) throw new Error(`${name} is incomplete in Firestore (missing ${id})`);
    text += parts[id].text?.stringValue ?? "";
  }
  JSON.parse(text); // never restore a broken file
  return text;
}

async function upload(name, text, updatedAt, oldChunks) {
  const chunks = [];
  for (let i = 0; i < text.length; i += CHUNK) chunks.push(text.slice(i, i + CHUNK));
  if (!chunks.length) chunks.push("");
  const writes = chunks.map((part, i) => ({ update: { name: docName(`${name}~${i}`), fields: { text: { stringValue: part } } } }));
  // the file's own doc goes last, so a reader never sees a new chunk count with old chunks missing
  writes.push({ update: { name: docName(name), fields: { updatedAt: { integerValue: String(updatedAt) }, chunks: { integerValue: String(chunks.length) }, bytes: { integerValue: String(Buffer.byteLength(text)) } } } });
  for (let i = chunks.length; i < oldChunks; i++) writes.push({ delete: docName(`${name}~${i}`) });
  await firestore("POST", ":commit", { writes });
}

const known = {}; // name -> { mtime, chunks } last synced

async function restore() {
  const metas = await getDocs(FILES);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const name of FILES) {
    const file = path.join(DATA_DIR, name);
    const meta = metas[name];
    let localMtime = 0;
    try {
      localMtime = fs.statSync(file).mtimeMs;
    } catch {}
    if (meta && num(meta.updatedAt) > localMtime + 1000) {
      const text = await download(name, meta);
      fs.writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
      fs.renameSync(`${file}.tmp`, file);
      fs.utimesSync(file, new Date(), new Date(num(meta.updatedAt)));
      cloud.restored.push(name);
    }
    let m = 0;
    try {
      m = fs.statSync(file).mtimeMs;
    } catch {}
    // in sync = just restored, or Firestore already has this version (or a newer one)
    const inSync = Boolean(meta) && (cloud.restored.includes(name) || num(meta.updatedAt) + 1000 >= m);
    known[name] = { mtime: inSync ? m : -1, chunks: meta ? num(meta.chunks) : 0 };
  }
}

let timer = null;
let running = false;

async function pushChanged() {
  if (running) return void (timer = setTimeout(pushChanged, DEBOUNCE_MS));
  running = true;
  try {
    for (const name of FILES) {
      const file = path.join(DATA_DIR, name);
      let st;
      try {
        st = fs.statSync(file);
      } catch {
        continue;
      }
      if (st.mtimeMs === known[name]?.mtime) continue;
      const text = fs.readFileSync(file, "utf8");
      try {
        JSON.parse(text);
      } catch {
        continue; // mid-write; the next change will pick it up
      }
      await upload(name, text, Math.round(st.mtimeMs), known[name]?.chunks || 0);
      known[name] = { mtime: st.mtimeMs, chunks: Math.max(1, Math.ceil(text.length / CHUNK)) };
    }
    cloud.lastSync = Date.now();
    cloud.lastError = "";
  } catch (e) {
    cloud.lastError = e.message;
    timer = setTimeout(pushChanged, 30_000); // try again later
  } finally {
    running = false;
    cloud.pending = false;
  }
}

function schedule() {
  cloud.pending = true;
  clearTimeout(timer);
  timer = setTimeout(pushChanged, DEBOUNCE_MS);
}

export async function startCloud() {
  const found = findKey();
  if (!found) return cloud;
  sa = found.key;
  Object.assign(cloud, { enabled: true, project: sa.project_id, keyFile: found.file });
  try {
    await restore();
  } catch (e) {
    cloud.lastError = e.message;
  }
  for (const name of FILES) fs.watchFile(path.join(DATA_DIR, name), { interval: 1500 }, schedule);
  schedule(); // upload anything that is newer here than in Firestore
  return cloud;
}

// Upload what's pending before Robin exits (Ctrl+C), so the last change isn't lost.
export async function flushCloud() {
  if (!cloud.enabled) return;
  clearTimeout(timer);
  await pushChanged().catch(() => {});
}

export const cloudStatus = () => ({
  enabled: cloud.enabled,
  project: cloud.project,
  restored: cloud.restored,
  lastSync: cloud.lastSync,
  lastError: cloud.lastError,
  pending: cloud.pending,
  keyDir: KEY_DIR,
});

// Runs at import time; server.js awaits this import before loading the rest of Robin.
await startCloud();
