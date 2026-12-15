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

async function up(url, probe) {
  try {
    const r = await fetch(url.replace(/\/+$/, "") + probe, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- find ComfyUI
// Returns { python, args, cwd } or null.
export function findComfy(configured) {
  const home = os.homedir();
  const roots = [configured, process.env.COMFYUI_PATH,
    path.join(home, "ComfyUI"), path.join(home, "Documents", "ComfyUI"), path.join(home, "Desktop", "ComfyUI"),
    path.join(home, "ComfyUI_windows_portable"), path.join(home, "Desktop", "ComfyUI_windows_portable"), path.join(home, "Downloads", "ComfyUI_windows_portable"),
    ...(WIN ? ["C:\\ComfyUI", "C:\\ComfyUI_windows_portable", "D:\\ComfyUI", "D:\\ComfyUI_windows_portable"] : ["/opt/ComfyUI"]),
  ].filter(Boolean);
  for (const root of roots) {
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

function launch(cmd, args, cwd, logName) {
  const log = fs.openSync(path.join(DATA_DIR, logName), "a");
  const child = spawn(cmd, args, { cwd, detached: true, windowsHide: true, stdio: ["ignore", log, log] });
  child.on("error", () => {});
  child.unref();
  return child;
}

const starting = new Map();

// Make sure ComfyUI answers at `url`; start it if it is on this PC and not running.
export function ensureComfy(url, { configuredPath, onProgress = () => {} } = {}) {
  if (!isLocal(url)) return Promise.resolve(false);
  if (starting.has(url)) return starting.get(url);
  const job = (async () => {
    if (await up(url, "/system_stats")) return true;
    const found = findComfy(configuredPath);
    if (!found) return false;
    onProgress(1, "Starting ComfyUI on this PC…");
    let exited = null;
    const child = launch(found.python, [...found.args, "--listen", "127.0.0.1", "--port", String(portOf(url))], found.cwd, "comfyui.log");
    child.on("exit", (code) => (exited = code));
    const t0 = Date.now();
    while (Date.now() - t0 < 180000) {
      await new Promise((r) => setTimeout(r, 1500));
      if (await up(url, "/system_stats")) return true;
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
