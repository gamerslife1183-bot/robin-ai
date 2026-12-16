// Starts local AI apps (ComfyUI, Ollama) on this PC by themselves when Robin needs them,
// so "generate locally" works without opening anything first.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { DATA_DIR } from "./store.js";

const WIN = process.platform === "win32";
const isLocal = (url) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?/i.test(url || "");
const portOf = (url) => Number(new URL(url).port) || 80;
const exists = (p) => {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
};

async function hasModels(url) {
  for (const f of ["diffusion_models", "checkpoints"]) {
    try {
      const r = await fetch(`${url}/models/${f}`, { signal: AbortSignal.timeout(2000) });
      if (r.ok && (await r.json()).length) return true;
    } catch {}
  }
  return false;
}

async function up(url, probe) {
  try {
    const r = await fetch(url.replace(/\/+$/, "") + probe, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- Comfy Desktop
// The Comfy Desktop app keeps its ComfyUI installs in a list under %APPDATA%\Comfy Desktop. Returns
// { python, args, cwd, modelsYaml, runningUrl, name } for the first installed one, or null.
export function findComfyDesktop() {
  const appData = process.env.APPDATA || path.join(os.homedir(), WIN ? "AppData/Roaming" : process.platform === "darwin" ? "Library/Application Support" : ".config");
  const dir = path.join(appData, "Comfy Desktop");
  let list = [];
  try {
    list = JSON.parse(fs.readFileSync(path.join(dir, "installations.json"), "utf8"));
  } catch {
    return null;
  }
  for (const inst of Array.isArray(list) ? list : []) {
    if (!inst?.installPath || (inst.status && inst.status !== "installed")) continue;
    const root = inst.installPath;
    const main = path.join(root, "ComfyUI", "main.py");
    if (!exists(main)) continue;
    const py = [path.join(root, "ComfyUI", ".venv", WIN ? "Scripts/python.exe" : "bin/python"), path.join(root, "standalone-env", WIN ? "python.exe" : "bin/python3")].find(exists);
    if (!py) continue;
    const yaml = path.join(dir, "instance-model-paths", `${inst.id}.yaml`);
    let runningUrl = "";
    try {
      const p = JSON.parse(fs.readFileSync(path.join(dir, "comfy-procs", `${inst.id}.json`), "utf8"));
      if (p.port) runningUrl = `http://127.0.0.1:${p.port}`;
    } catch {}
    let io = {};
    try {
      const s = JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8"));
      io = { input: s.inputDir, output: s.outputDir, models: s.modelsDirs || [] };
    } catch {}
    const args = ["-s", path.join("ComfyUI", "main.py")];
    if (exists(yaml)) args.push("--extra-model-paths-config", yaml);
    if (io.input && exists(io.input)) args.push("--input-directory", io.input);
    if (io.output && exists(io.output)) args.push("--output-directory", io.output);
    return { python: py, args, cwd: root, runningUrl, name: "Comfy Desktop", modelDirs: io.models || [] };
  }
  return null;
}

// Every ComfyUI models folder on this PC (Comfy Desktop's and any other ComfyUI), so whichever ComfyUI
// Robin starts can use models downloaded for the others - nothing has to be downloaded twice.
const FOLDERS = ["checkpoints", "diffusion_models", "unet", "text_encoders", "clip", "vae", "loras", "upscale_models", "model_patches", "audio_encoders", "clip_vision", "controlnet", "embeddings", "background_removal", "latent_upscale_models"];
function sharedModelsYaml(skipRoot) {
  const roots = new Set();
  for (const r of comfyRoots()) {
    const m = path.join(r, "ComfyUI", "models");
    const m2 = path.join(r, "models");
    for (const d of [m, m2]) if (exists(d) && path.resolve(r) !== path.resolve(skipRoot || "")) roots.add(path.resolve(d));
  }
  for (const d of findComfyDesktop()?.modelDirs || []) if (exists(d)) roots.add(path.resolve(d));
  if (!roots.size) return null;
  let i = 0;
  const yaml = [...roots].map((base) => `robin_${i++}:\n  base_path: '${base.replace(/'/g, "''")}'\n${FOLDERS.map((f) => `  ${f}: ${f}/`).join("\n")}`).join("\n\n");
  const file = path.join(DATA_DIR, "comfy-shared-models.yaml");
  fs.writeFileSync(file, yaml + "\n");
  return file;
}

// ---------------------------------------------------------------- find ComfyUI
const comfyRoots = (configured) => {
  const home = os.homedir();
  return [configured, process.env.COMFYUI_PATH,
    path.join(home, "ComfyUI"), path.join(home, "Documents", "ComfyUI"), path.join(home, "Desktop", "ComfyUI"),
    path.join(home, "ComfyUI_windows_portable"), path.join(home, "Desktop", "ComfyUI_windows_portable"), path.join(home, "Downloads", "ComfyUI_windows_portable"),
    ...(WIN ? ["C:\\ComfyUI", "C:\\ComfyUI_windows_portable", "D:\\ComfyUI", "D:\\ComfyUI_windows_portable"] : ["/opt/ComfyUI"]),
  ].filter(Boolean);
};

/** Is there any ComfyUI on this PC (Comfy Desktop or a folder)? */
export const hasComfy = () => !!(findComfyDesktop() || findComfy());

// Returns { python, args, cwd } or null. A folder set in Settings wins, then Comfy Desktop, then the usual folders.
export function findComfy(configured, { desktop = false } = {}) {
  if (desktop && !configured) {
    const d = findComfyDesktop();
    if (d) return d;
  }
  for (const root of comfyRoots(configured)) {
    // Portable build: python_embeded + ComfyUI/main.py
    const embedded = path.join(root, "python_embeded", "python.exe");
    if (exists(embedded) && exists(path.join(root, "ComfyUI", "main.py"))) return { python: embedded, args: ["-s", path.join("ComfyUI", "main.py"), "--windows-standalone-build"], cwd: root };
    if (!exists(path.join(root, "main.py"))) continue;
    for (const venv of ["venv", ".venv", "env"]) {
      const py = WIN ? path.join(root, venv, "Scripts", "python.exe") : path.join(root, venv, "bin", "python");
      if (exists(py)) return { python: py, args: ["main.py"], cwd: root };
    }
    return { python: WIN ? "python" : "python3", args: ["main.py"], cwd: root };
  }
  return null;
}

// Started in the background with no window. On Windows a *detached* process always gets its own console
// window (Node ignores windowsHide then), so there it stays attached to Robin: hidden, and closed with Robin.
function launch(cmd, args, cwd, logName) {
  const log = fs.openSync(path.join(DATA_DIR, logName), "a");
  const child = spawn(cmd, args, { cwd, detached: !WIN, windowsHide: true, stdio: ["ignore", log, log] });
  child.on("error", () => {});
  child.unref();
  return child;
}

// ComfyUI that Robin started itself is stopped again once nothing has used it for a while
// (Settings → Local → "Stop ComfyUI"). A ComfyUI you opened yourself is never touched.
const owned = new Map(); // url -> child process
const busy = new Map(); // url -> running generations
const idleTimers = new Map();
function stopOwned(url) {
  const child = owned.get(url);
  owned.delete(url);
  if (!child || child.exitCode !== null) return;
  try {
    if (WIN) spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () => {});
    else process.kill(-child.pid, "SIGTERM");
  } catch {
    try { child.kill(); } catch {}
  }
}
// Call when a generation starts; call the returned function when it ends.
export function holdComfy(url, idleMinutes = 0) {
  clearTimeout(idleTimers.get(url));
  busy.set(url, (busy.get(url) || 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const n = (busy.get(url) || 1) - 1;
    busy.set(url, n);
    const mins = Number(idleMinutes);
    if (n > 0 || !owned.has(url) || mins < 0) return;
    // "After the task" still waits 30 s, so the steps of one flow don't restart ComfyUI between them.
    idleTimers.set(url, setTimeout(() => { if (!busy.get(url)) stopOwned(url); }, Math.max(30, mins * 60) * 1000));
  };
}
process.on("exit", () => { for (const url of owned.keys()) stopOwned(url); });
for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => { for (const url of [...owned.keys()]) stopOwned(url); process.exit(0); });

const starting = new Map();

// Make sure ComfyUI answers at `url`; start it if it is on this PC and not running.
// Resolves to the address of a ComfyUI that answers (the Settings one, or the Comfy Desktop app's own if it is
// open), starting one hidden if needed. Resolves to "" when there is no ComfyUI on this PC.
export function ensureComfy(url, { configuredPath, onProgress = () => {} } = {}) {
  if (!isLocal(url)) return Promise.resolve(url);
  if (starting.has(url)) return starting.get(url);
  const job = (async () => {
    if (await up(url, "/system_stats")) return url;
    const desk = findComfyDesktop();
    // The Comfy Desktop app's own ComfyUI, if it's open and has a model to generate with.
    if (desk?.runningUrl && desk.runningUrl !== url && (await up(desk.runningUrl, "/system_stats")) && (await hasModels(desk.runningUrl))) return desk.runningUrl;
    const found = findComfy(configuredPath, { desktop: true });
    if (!found) return "";
    onProgress(1, `Starting ${found.name || "ComfyUI"} on this PC…`);
    let exited = null;
    const shared = sharedModelsYaml(found.cwd);
    const extra = shared ? (found.args.includes("--extra-model-paths-config") ? [shared] : ["--extra-model-paths-config", shared]) : [];
    const args = [...found.args];
    const at = args.indexOf("--extra-model-paths-config");
    if (at >= 0 && extra.length) args.splice(at + 2, 0, ...extra);
    else args.push(...extra);
    const child = launch(found.python, [...args, "--listen", "127.0.0.1", "--port", String(portOf(url))], found.cwd, "comfyui.log");
    owned.set(url, child);
    child.on("exit", (code) => { exited = code; if (owned.get(url) === child) owned.delete(url); });
    const t0 = Date.now();
    while (Date.now() - t0 < 180000) {
      await new Promise((r) => setTimeout(r, 1500));
      if (await up(url, "/system_stats")) return url;
      if (exited !== null) throw new Error(`ComfyUI stopped while starting (exit ${exited}). See ${path.join(DATA_DIR, "comfyui.log")}.`);
      onProgress(1, `Starting ComfyUI on this PC… ${Math.round((Date.now() - t0) / 1000)}s`);
    }
    throw new Error("ComfyUI took more than 3 minutes to start. Try again in a moment.");
  })();
  starting.set(url, job);
  job.finally(() => starting.delete(url)).catch(() => {});
  return job;
}

// Make sure Ollama answers; start `ollama serve` if it is installed.
export function ensureOllama(url) {
  if (!isLocal(url)) return Promise.resolve(false);
  if (starting.has(url)) return starting.get(url);
  const job = (async () => {
    if (await up(url, "/api/tags")) return true;
    const candidates = WIN ? [path.join(process.env.LOCALAPPDATA || "", "Programs", "Ollama", "ollama.exe"), "ollama"] : ["ollama", "/usr/local/bin/ollama"];
    const bin = candidates.find((c) => c === "ollama" || exists(c));
    let failed = false;
    try {
      launch(bin, ["serve"], os.homedir(), "ollama.log").on("error", () => (failed = true));
    } catch {
      return false;
    }
    for (let i = 0; i < 20 && !failed; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (await up(url, "/api/tags")) return true;
    }
    return false;
  })();
  starting.set(url, job);
  job.finally(() => starting.delete(url)).catch(() => {});
  return job;
}
