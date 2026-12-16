// Sets up Robin's open-source brain by itself: when this PC has ComfyUI, Robin also makes sure Ollama is
// installed and the brain model (default qwen3:8b, about 5 GB) is downloaded, in the background, at start.
// Until it's ready, brain features run on ComfyUI's own Qwen3 text model. Settings → Local → "Set up the
// brain by itself" turns this off.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { getConfig } from "./store.js";
import { hasComfy, ensureOllama } from "./launcher.js";

const WIN = process.platform === "win32";
export const brain = { state: "idle", message: "", percent: 0, model: "" };
const set = (state, message, percent = brain.percent) => Object.assign(brain, { state, message, percent });

const ollamaBin = () => (WIN ? [path.join(process.env.LOCALAPPDATA || "", "Programs", "Ollama", "ollama.exe")] : ["/usr/local/bin/ollama", "/usr/bin/ollama", "/opt/homebrew/bin/ollama"]).find((p) => fs.existsSync(p));

function run(cmd, args) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { windowsHide: true, stdio: "ignore" });
    p.on("error", () => resolve(-1));
    p.on("exit", (code) => resolve(code ?? -1));
  });
}

let running = null;
export function setupBrain({ force = false } = {}) {
  if (running) return running;
  running = (async () => {
    const L = getConfig().local;
    const model = (L.ollamaModel || "qwen3:8b").trim();
    brain.model = model;
    if (!force && L.autoBrain === false) return set("off", "Automatic brain setup is off.");
    if (!force && !hasComfy()) return set("skipped", "No ComfyUI on this PC, so the brain isn't set up automatically.");
    const url = (L.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");

    // 1. Ollama
    if (!(await ensureOllama(url))) {
      if (!ollamaBin()) {
        if (!WIN) return set("needs-ollama", "Install Ollama from ollama.com, then restart Robin.");
        set("installing", "Installing Ollama (the open-source model runner)…", 0);
        const code = await run("winget", ["install", "--id", "Ollama.Ollama", "-e", "--source", "winget", "--silent", "--disable-interactivity", "--accept-package-agreements", "--accept-source-agreements"]);
        if (!ollamaBin()) return set("error", `Couldn't install Ollama automatically (winget ${code}). Install it from ollama.com, then restart Robin.`);
      }
      if (!(await ensureOllama(url))) return set("error", "Ollama is installed but didn't start. Open the Ollama app once, then restart Robin.");
    }

    // 2. The model
    const tags = await fetch(`${url}/api/tags`).then((r) => r.json()).catch(() => ({ models: [] }));
    const have = (tags.models || []).some((m) => m.name === model || m.name === `${model}:latest`);
    if (!have) {
      set("downloading", `Downloading ${model} (the brain model)…`, 0);
      const r = await fetch(`${url}/api/pull`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, stream: true }) });
      if (!r.ok || !r.body) return set("error", `Ollama couldn't download ${model} (${r.status}).`);
      const dec = new TextDecoder();
      let buf = "";
      let failed = "";
      for await (const chunk of r.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          try {
            const j = JSON.parse(line);
            if (j.error) failed = j.error;
            if (j.total && j.completed) set("downloading", `Downloading ${model}… ${(j.completed / 1e9).toFixed(1)} / ${(j.total / 1e9).toFixed(1)} GB`, Math.round((j.completed / j.total) * 100));
          } catch {}
        }
      }
      if (failed) return set("error", `Download of ${model} failed: ${failed}`);
    }
    return set("ready", `${model} is ready on this PC.`, 100);
  })()
    .catch((e) => set("error", e.message))
    .finally(() => (running = null));
  return running;
}
