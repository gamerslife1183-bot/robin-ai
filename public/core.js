// Shared helpers + UI components for Robin.ai
export const S = { models: {}, config: {}, brands: [], actors: [], flows: [], flowTemplates: [], pihScenes: {}, ffmpeg: false };

// Opened from GitHub Pages: the page lives online, but every request goes to Robin on THIS computer.
// Opened from Robin itself (http://localhost:4477): BASE is empty and everything stays same-origin.
export const HOSTED = !!document.querySelector('meta[name="robin-hosted"]');
const pickBase = () => {
  const q = new URLSearchParams(location.search).get("robin");
  if (q && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(q)) localStorage.setItem("robinUrl", q);
  return localStorage.getItem("robinUrl") || "http://localhost:4477";
};
export const BASE = HOSTED ? pickBase() : "";

// Signed-in session. On Robin's own page it is an HttpOnly cookie; the online page keeps a token for the Robin on this PC.
const TOKEN_KEY = `robinToken:${BASE}`;
export const auth = {
  get token() { return HOSTED ? localStorage.getItem(TOKEN_KEY) || "" : ""; },
  set token(v) { if (HOSTED) v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); },
  mediaToken: "",
};
export const authHeaders = () => (auth.token ? { authorization: `Bearer ${auth.token}` } : {});
// <img>/<video> on the online page can't send headers, so media links carry a read-only token.
export const mediaUrl = (u) => {
  if (!BASE || typeof u !== "string" || !u.startsWith("/media/")) return u;
  return BASE + u + (auth.mediaToken && !u.includes("t=") ? `${u.includes("?") ? "&" : "?"}t=${auth.mediaToken}` : "");
};
// Online page fallback: if the browser refuses an <img>/<video> link to this PC (some browsers block page
// elements that point at localhost, or the link pass ran out), fetch the file over the signed-in connection
// the rest of the page already uses and show it from memory.
const healed = new Map();
// If the file really is gone (deleted, or a library restored on another PC), show that instead of a broken image.
const missing = (el) => el.isConnected && el.replaceWith(h("div.media-missing", { title: "The library still lists this file, but the file itself isn't on this PC." }, h("span", "⚠"), h("span", "File not on this PC")));
export function healMedia(el) {
  el.addEventListener("error", async () => {
    const src = el.getAttribute("src") || "";
    if (!HOSTED || el.dataset.healed || !src.startsWith(BASE + "/media/")) return missing(el);
    el.dataset.healed = "1";
    const clean = src.replace(/([?&])t=[^&]*&?/, "$1").replace(/[?&]$/, "");
    try {
      let url = healed.get(clean);
      if (!url) {
        const r = await fetch(clean, { headers: authHeaders() });
        if (!r.ok) return missing(el);
        url = URL.createObjectURL(await r.blob());
        healed.set(clean, url);
      }
      el.src = url;
    } catch {
      missing(el);
    }
  });
  return el;
}
const fixMedia = (v) => {
  if (!BASE || v == null) return v;
  if (typeof v === "string") return mediaUrl(v);
  if (Array.isArray(v)) return v.map(fixMedia);
  if (typeof v === "object") for (const k of Object.keys(v)) v[k] = fixMedia(v[k]);
  return v;
};

export async function api(path, { method, body } = {}) {
  const res = await fetch(BASE + path, {
    method: method || (body ? "POST" : "GET"),
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...authHeaders() },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = fixMedia(await res.json().catch(() => ({})));
  if (res.status === 401 && data.login) {
    window.dispatchEvent(new Event("robin:signed-out"));
    throw new Error("Please sign in again");
  }
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

export async function refreshState() {
  Object.assign(S, await api("/api/state"));
  return S;
}

// h("div.card#id", {onclick, class, style, html}, ...children)
export function h(sel, props = {}, ...kids) {
  if (props == null || typeof props !== "object" || props instanceof Node || Array.isArray(props)) {
    kids.unshift(props);
    props = {};
  }
  const [, tag = "div", rest = ""] = /^([a-z0-9-]*)(.*)$/i.exec(sel);
  const el = document.createElement(tag || "div");
  for (const part of rest.match(/[.#][^.#]+/g) || []) part[0] === "." ? el.classList.add(part.slice(1)) : (el.id = part.slice(1));
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className += " " + v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "html") el.innerHTML = v;
    else if (k === "value") el.value = v;
    else if (k === "checked" || k === "selected" || k === "disabled" || k === "muted" || k === "autoplay" || k === "loop" || k === "controls") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  const add = (c) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) return c.forEach(add);
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  return el;
}

export const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Minimal, safe markdown: escape first, then bold/italic/code/lists/paragraphs/links.
export function md(text = "") {
  const lines = esc(text).split("\n");
  let out = "";
  let list = null;
  const inline = (s) =>
    s
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/(^|\s)\*([^*]+)\*/g, "$1<i>$2</i>")
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  for (const line of lines) {
    const ul = /^\s*[-*•]\s+(.*)/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)/.exec(line);
    if (ul || ol) {
      const t = ul ? "ul" : "ol";
      if (list !== t) {
        if (list) out += `</${list}>`;
        out += `<${t}>`;
        list = t;
      }
      out += `<li>${inline((ul || ol)[1])}</li>`;
      continue;
    }
    if (list) {
      out += `</${list}>`;
      list = null;
    }
    const hd = /^#{1,4}\s+(.*)/.exec(line);
    if (hd) out += `<p><b>${inline(hd[1])}</b></p>`;
    else if (line.trim()) out += `<p>${inline(line)}</p>`;
  }
  if (list) out += `</${list}>`;
  return out;
}

export const tagify = (s = "") => esc(s).replace(/\[([^\]]+)\]/g, '<span class="tag">[$1]</span>');

// Provider errors are long (quota links, metric names...). Turn them into one short sentence that says what to do;
// the full text stays one click away.
export function shortError(raw, label = "") {
  const full = String(raw?.message || raw || "Something went wrong").trim();
  const m = /^(?:[^:\n]{1,40}:\s*)?([A-Za-z0-9 .()\-]{2,40}?) failed(?: \((\d{3})[^)]*\))?:\s*/.exec(full);
  const who = (m?.[1] || label || "").trim();
  const status = m?.[2] || (/\((\d{3})\b/.exec(full) || [])[1] || "";
  const rest = m ? full.slice(m[0].length) : full;
  const low = full.toLowerCase();
  const W = who ? `${who}: ` : "";
  let s;
  if (/free.?tier/.test(low) && /limit: ?0\b/.test(low)) s = `${W}not included in the free plan. Turn on billing for this API key, or pick another model.`;
  else if (status === "429" || /quota|rate.?limit|resource_exhausted|no credits|insufficient.?(credit|balance|funds)/.test(low)) s = `${W}out of quota or credits. Wait a minute, check billing, or pick another model.`;
  else if (/api.?key not valid|invalid api key|incorrect api key|api_key_invalid|unauthenticated/.test(low) || status === "401") s = `${W}the API key was refused. Check it in Settings → Connections.`;
  else if (/econnrefused|fetch failed|enotfound|etimedout|couldn't reach|could not reach|failed to fetch/.test(low)) { const app = who || (/reach ([A-Za-z0-9.]+)/i.exec(full) || [])[1]; s = `Couldn't connect${app ? ` to ${app}` : ""}. Check that it's running and you're online.`; }
  else if (/safety|prohibited|content policy|moderation|blocked by/.test(low)) s = `${W}blocked by the model's safety filter. Try rewording the prompt.`;
  else {
    const parts = rest.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").split(/(?<=[.!?])\s+/);
    let t = "";
    for (const p of parts) { if (t && (t + " " + p).length > 150) break; t = t ? `${t} ${p}` : p; }
    if (t.length > 150) t = t.slice(0, 147).trimEnd() + "…";
    s = W + (t || "Something went wrong");
  }
  return { short: s.charAt(0).toUpperCase() + s.slice(1), full };
}
// A short error line for cards and nodes; hover shows the full text.
export const errLine = (raw, sel = "div.err-line") => { const { short, full } = shortError(raw); return h(sel, { title: full }, "⚠ " + short); };

export function toast(msg, type = "", { label } = {}) {
  const box = document.getElementById("toasts");
  let text = msg, full = "";
  if (type === "bad") ({ short: text, full } = shortError(msg, label));
  if ([...box.children].some((x) => x.dataset.msg === text)) return; // same popup already showing
  const t = h("div.toast", { class: type, "data-msg": text }, h("span", text));
  let timer = setTimeout(() => t.remove(), type === "bad" ? 8000 : 4500);
  if (full && full !== text) {
    t.append(h("button.toast-more", { onclick: (e) => {
      e.stopPropagation();
      clearTimeout(timer);
      e.currentTarget.replaceWith(h("div.toast-full", full));
      timer = setTimeout(() => t.remove(), 30000);
    } }, "Details"));
  }
  t.addEventListener("click", (e) => { if (!e.target.closest(".toast-full")) t.remove(); });
  box.append(t);
}

export async function busy(btn, fn) {
  const label = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<span class="spin-sm"></span> Working…`;
  try {
    return await fn();
  } catch (e) {
    toast(e.message, "bad");
    throw e;
  } finally {
    btn.disabled = false;
    btn.innerHTML = label;
  }
}

// ---------- hand-off between pages (e.g. "make a talking video from this script") ----------
export const handoff = {
  set(key, val) {
    sessionStorage.setItem(`robin:${key}`, JSON.stringify(val));
  },
  take(key) {
    const v = sessionStorage.getItem(`robin:${key}`);
    sessionStorage.removeItem(`robin:${key}`);
    return v ? JSON.parse(v) : null;
  },
};
export const go = (route) => (location.hash = `#/${route}`);

// ---------- jobs ----------
const watched = new Map(); // id -> {job, listeners:Set}
let pollTimer = null;

export function track(job, onUpdate) {
  let w = watched.get(job.id);
  if (!w) {
    w = { job, listeners: new Set() };
    watched.set(job.id, w);
  }
  if (onUpdate) {
    w.listeners.add(onUpdate);
    onUpdate(w.job);
  }
  renderTray();
  if (!pollTimer) pollTimer = setInterval(poll, 2500);
  return () => w.listeners.delete(onUpdate);
}

async function poll() {
  const ids = [...watched.values()].filter((w) => w.job.status === "running").map((w) => w.job.id);
  if (!ids.length) {
    clearInterval(pollTimer);
    pollTimer = null;
    renderTray();
    return;
  }
  try {
    const { jobs } = await api(`/api/jobs?ids=${ids.join(",")}`);
    for (const j of jobs) {
      const w = watched.get(j.id);
      const was = w.job.status;
      w.job = j;
      w.listeners.forEach((fn) => fn(j));
      if (was === "running" && j.status === "done") toast(`✅ ${labelOf(j)} ready`, "ok");
      if (was === "running" && j.status === "failed") toast(j.error, "bad", { label: labelOf(j) });
    }
  } catch {}
  renderTray();
}

const labelOf = (j) => ({ image: "Image", video: "Video", actor: "Actors", "product-in-hand": "Product shots", edit: "Edit", lookalike: "Lookalike", "talking-actor": "Talking actor", flow: "Flow", canvas: "Flow" })[j.type] || j.type;

function renderTray() {
  const running = [...watched.values()].filter((w) => w.job.status === "running");
  const pill = document.getElementById("jobs-pill");
  document.getElementById("jobs-count").textContent = running.length;
  pill.classList.toggle("busy", running.length > 0);
  const tray = document.getElementById("tray");
  tray.replaceChildren(
    ...running.slice(0, 4).map(({ job }) =>
      h("div.tray-item", h("div.row.between", h("span.t", labelOf(job)), h("span.muted", `${job.progress || 0}%`)), h("div.m", job.message || ""), h("div.progress", h("div", { style: { width: `${job.progress || 2}%` } }))),
    ),
  );
}

// ---------- modal ----------
export function openModal(title, body, { width } = {}) {
  const root = document.getElementById("modal-root");
  const close = () => back.remove();
  const back = h(
    "div.modal-back",
    { onclick: (e) => e.target === back && close() },
    h("div.modal", { style: width ? { width } : {} }, h("header", h("h2", { style: { margin: 0 } }, title), h("button.btn.ghost.sm", { onclick: close }, "✕")), h("div.mbody", body)),
  );
  root.append(back);
  const onKey = (e) => e.key === "Escape" && (close(), document.removeEventListener("keydown", onKey));
  document.addEventListener("keydown", onKey);
  return close;
}

// ---------- small dialogs (instead of the browser's confirm / prompt boxes) ----------
// dialog({ title, message, ok, danger, fields: [{ name, label, value, placeholder, hint }] })
// resolves to true / the field values when confirmed, or null when cancelled.
export function dialog({ title, message = "", ok = "OK", cancel = "Cancel", danger = false, fields = [] } = {}) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const inputs = fields.map((f) => h("input", { type: "text", value: f.value ?? "", placeholder: f.placeholder || "", autocomplete: "off" }));
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      document.removeEventListener("keydown", onKey, true);
      back.remove();
      prevFocus?.focus?.();
      resolve(val);
    };
    const submit = () => {
      if (!fields.length) return finish(true);
      const out = Object.fromEntries(fields.map((f, i) => [f.name, inputs[i].value.trim()]));
      const missing = fields.findIndex((f, i) => f.required && !out[f.name]);
      if (missing >= 0) return inputs[missing].focus(), inputs[missing].classList.add("dlg-missing");
      finish(out);
    };
    const okBtn = h(danger ? "button.btn.dlg-danger" : "button.btn.primary", { onclick: submit }, ok);
    const back = h(
      "div.dlg-back",
      { onclick: (e) => e.target === back && finish(null) },
      h("div.dlg", { role: "dialog", "aria-modal": "true" },
        h("h3", title),
        message && h("p.dlg-msg", message),
        ...fields.map((f, i) => h("label.dlg-field", f.label && h("span", f.label), inputs[i], f.hint && h("small.muted", f.hint))),
        h("div.dlg-acts", h("button.btn", { onclick: () => finish(null) }, cancel), okBtn)),
    );
    // Capture phase, so Escape closes only this dialog and not the window under it.
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); finish(null); }
      else if (e.key === "Enter" && !e.isComposing && e.target.tagName !== "TEXTAREA") { e.preventDefault(); e.stopImmediatePropagation(); submit(); }
    };
    document.addEventListener("keydown", onKey, true);
    document.body.append(back);
    (inputs[0] || okBtn).focus();
    inputs[0]?.select();
  });
}
export const confirmBox = (title, message, { ok = "Delete", danger = true } = {}) => dialog({ title, message, ok, danger }).then(Boolean);

// ---------- uploads + picker ----------
export function fileToDataUrl(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

export async function uploadFile(file) {
  if (file.size > 250 * 1024 * 1024) throw new Error("File too large (250 MB max)");
  const { media } = await api("/api/upload", { body: { name: file.name, dataUrl: await fileToDataUrl(file) } });
  return media;
}

export function pickMedia({ kind = "image", title } = {}) {
  return new Promise(async (resolve) => {
    let close;
    const accept = kind === "any" ? "image/*,video/*,audio/*" : `${kind}/*`;
    const input = h("input", { type: "file", accept, style: { display: "none" } });
    input.onchange = async () => {
      if (!input.files[0]) return;
      try {
        const m = await uploadFile(input.files[0]);
        close();
        resolve(m);
      } catch (e) {
        toast(e.message, "bad");
      }
    };
    const grid = h("div.media-grid", h("div.muted", "Loading…"));
    const body = h("div.stack", h("div.row.between", h("span.muted", "Upload a file or pick from your library"), h("button.btn.primary", { onclick: () => input.click() }, "⬆ Upload"), input), grid);
    close = openModal(title || `Choose ${kind === "any" ? "media" : kind}`, body);
    const { media } = await api(`/api/media${kind === "any" ? "" : `?kind=${kind}`}`);
    grid.replaceChildren(
      ...(media.length
        ? media.map((m) => h("div.mcard", { onclick: () => (close(), resolve(m)), style: { cursor: "pointer" } }, h("div.thumb", { style: { cursor: "pointer" } }, mediaEl(m, { muted: true })), h("div.meta", m.prompt || m.source)))
        : [h("div.empty", "Nothing here yet - upload a file.")]),
    );
  });
}

export function mediaEl(m, { controls = false, muted = true } = {}) {
  if (m.kind === "image") return healMedia(h("img", { src: m.url, loading: "lazy", alt: m.prompt || "" }));
  if (m.kind === "video") {
    const v = healMedia(h("video", { src: m.url, muted, loop: true, playsinline: true, preload: "metadata", controls }));
    if (!controls) {
      v.addEventListener("mouseenter", () => v.play().catch(() => {}));
      v.addEventListener("mouseleave", () => v.pause());
    }
    return v;
  }
  if (m.kind === "audio") return h("div", h("div.audio-ico", "♪"), h("audio", { src: m.url, controls: true }));
  return h("div.audio-ico", "📄");
}

// A drop-zone that holds one media item. Returns {el, get value(), set(m)}
export function mediaSlot({ label = "Add image", kind = "image", value = null, onChange } = {}) {
  let cur = value;
  const el = h("div.slot");
  const render = () => {
    el.classList.toggle("filled", !!cur);
    el.replaceChildren(
      ...(cur
        ? [mediaEl(cur, { muted: true }), h("button.x", { title: "Remove", onclick: (e) => (e.stopPropagation(), set(null)) }, "✕")]
        : [h("div", h("div", { style: { fontSize: "22px", marginBottom: "4px" } }, kind === "video" ? "🎬" : kind === "audio" ? "🎙" : "🖼"), label, h("div.small", { style: { opacity: 0.7 } }, "click or drop"))]),
    );
  };
  const set = (m) => {
    cur = m;
    render();
    onChange?.(m);
  };
  el.onclick = async () => set(await pickMedia({ kind }));
  el.ondragover = (e) => (e.preventDefault(), el.classList.add("drag"));
  el.ondragleave = () => el.classList.remove("drag");
  el.ondrop = async (e) => {
    e.preventDefault();
    el.classList.remove("drag");
    const f = e.dataTransfer.files[0];
    if (f)
      try {
        set(await uploadFile(f));
      } catch (er) {
        toast(er.message, "bad");
      }
  };
  render();
  return {
    el,
    get value() {
      return cur;
    },
    set,
  };
}

export function multiSlots({ max = 4, label = "Ref", kind = "image" } = {}) {
  const slots = Array.from({ length: max }, (_, i) => mediaSlot({ label: `${label} ${i + 1}`, kind }));
  return { el: h("div.slots", slots.map((s) => s.el)), get values() { return slots.map((s) => s.value).filter(Boolean); }, slots };
}

// ---------- selects ----------
const PROVIDER_NAMES = { anthropic: "Claude (Anthropic)", google: "Google", openai: "OpenAI", fal: "fal.ai", replicate: "Replicate", elevenlabs: "ElevenLabs", local: "Local (your PC)" };

export function modelSelect(kind, value, filter = () => true, { allowDefault = true } = {}) {
  const list = (S.models[kind] || []).filter(filter);
  const sel = h("select");
  if (allowDefault) {
    const d = S.config.defaults?.[kind] || "";
    // Nothing connected for the default image model: Robin makes images with ComfyUI on this PC.
    const local = kind === "image" && d && !keyOk(d.split(":")[0]);
    // No key for the default text model: the server writes with the local brain (Ollama) instead.
    const localText = kind === "llm" && (!d || !keyOk(d.split(":")[0]));
    const shown = local ? "ComfyUI on this PC" : localText ? "local AI on this PC" : d.split(":").pop() || "auto";
    // When the default needs a key that isn't set, "Default" sends ComfyUI by name, so it also works with an older Robin.
    sel.append(h("option", { value: local ? "local:comfyui" : "", selected: !value }, `Default (${shown})`));
  }
  const groups = {};
  for (const m of list) (groups[m.provider] ||= []).push(m);
  for (const [p, ms] of Object.entries(groups)) sel.append(h("optgroup", { label: PROVIDER_NAMES[p] || p }, ms.map((m) => h("option", { value: m.id, selected: m.id === value }, m.name + (modelKeyOk(m) ? "" : "  · needs key")))));
  sel.append(h("option", { value: "__custom" }, "Custom model id…"));
  if (value && !list.some((m) => m.id === value)) sel.append(h("option", { value, selected: true }, value));
  sel.addEventListener("change", async () => {
    if (sel.value !== "__custom") return;
    const r = await dialog({ title: "Custom model", ok: "Use model", fields: [{ name: "id", label: 'Model id, as "provider:model"', placeholder: "fal:fal-ai/kling-video/v2.5-turbo/pro/text-to-video", hint: "Examples: replicate:owner/model · google:veo-3.1-generate-preview", required: true }] });
    const id = r?.id;
    if (id && id.includes(":")) {
      sel.insertBefore(h("option", { value: id }, id), sel.lastChild);
      sel.value = id;
    } else sel.value = "";
  });
  return sel;
}

export function keyOk(provider) {
  if (provider === "local") return true;
  if (provider === "google") return !!(S.config.keys?.google || S.config.keys?.vertex);
  return !!S.config.keys?.[provider];
}
// Brain features (research, scripts, agent) run on Claude when there's a key, otherwise on the local model.
export function brainBadge() {
  const local = !S.config.keys?.anthropic || (S.config.defaults?.llm || "").startsWith("local:");
  return local ? h("div.badge", { title: "Runs on your own PC: Ollama, or ComfyUI's Qwen3 text model (Settings → Local). Add a Claude key to use Claude instead.", style: { alignSelf: "flex-start", width: "fit-content", marginBottom: "10px" } }, "Runs on your local model (free)") : null;
}
// A Vertex AI key covers Google's Gemini models only; Imagen and Veo need the AI Studio key.
export function modelKeyOk(m) {
  if (m.provider === "google" && !S.config.keys?.google) return !!S.config.keys?.vertex && m.id.startsWith("google:gemini");
  return keyOk(m.provider);
}

export function chipGroup(options, value, { multi = false, onChange } = {}) {
  let cur = multi ? new Set(value || []) : value;
  const el = h("div.chips");
  const render = () =>
    el.replaceChildren(
      ...options.map((o) => {
        const [val, lab] = Array.isArray(o) ? o : [o, o];
        const on = multi ? cur.has(val) : cur === val;
        return h(
          "span.chip",
          {
            class: on ? "on" : "",
            onclick: () => {
              if (multi) cur.has(val) ? cur.delete(val) : cur.add(val);
              else cur = val;
              render();
              onChange?.(multi ? [...cur] : cur);
            },
          },
          lab,
        );
      }),
    );
  render();
  return { el, get value() { return multi ? [...cur] : cur; } };
}

export const aspectChips = (v = "9:16", opts = ["9:16", "1:1", "4:5", "16:9"]) => chipGroup(opts.map((a) => [a, a === "9:16" ? "9:16 · Reels/TikTok" : a === "16:9" ? "16:9 · YouTube" : a === "4:5" ? "4:5 · Feed" : a]), v);

export const field = (label, control, hint) => h("div.field", h("label", h("span", label), hint ? h("span.small", { style: { fontWeight: 400, color: "var(--dim)" } }, hint) : null), control instanceof Node ? control : control.el);

// ---------- media cards + results ----------
export const ACTIONS = {}; // filled by views: animate(m), edit(m), actor(m), product(m), chat(m)

export function mediaCard(m, { selectable, onSelect, selected, onDelete } = {}) {
  const thumb = h("div.thumb", { onclick: () => lightbox(m) }, mediaEl(m), h("span.badge.kind", m.kind));
  const acts = h(
    "div.acts",
    h("a.btn", { href: m.url, download: `robin-${m.id}.${m.file.split(".").pop()}`, title: "Download" }, "⬇"),
    m.kind === "image" && h("button.btn", { onclick: () => ACTIONS.animate?.(m), title: "Animate into a video" }, "▶ Animate"),
    m.kind === "image" && h("button.btn", { onclick: () => ACTIONS.edit?.(m), title: "Magic edit" }, "✎ Edit"),
    m.kind === "image" && h("button.btn", { onclick: () => ACTIONS.actor?.(m), title: "Save as actor" }, "☺ Actor"),
    h(
      "button.btn.danger",
      {
        title: "Delete",
        onclick: async (e) => {
          if (!(await confirmBox("Delete this file?", "It's removed from your library for good. This can't be undone."))) return;
          await api(`/api/media/${m.id}`, { method: "DELETE" });
          e.target.closest(".mcard").remove();
          onDelete?.(m);
        },
      },
      "🗑",
    ),
  );
  const card = h("div.mcard", thumb, h("div.meta", { title: m.prompt }, m.prompt || m.source), acts);
  if (selectable) {
    const cb = h("input.sel", { type: "checkbox", checked: selected, onclick: (e) => e.stopPropagation(), onchange: (e) => onSelect?.(m, e.target.checked) });
    card.append(cb);
  }
  return card;
}

// Adds a live placeholder for a job into `grid`, replaced by media cards when it finishes.
export function jobInto(grid, job, { onDone, count = 1 } = {}) {
  const holders = Array.from({ length: Math.max(1, count) }, () => {
    const msg = h("div.pending-msg", "Starting…");
    const bar = h("div", { style: { width: "2%" } });
    const el = h("div.mcard.pending", h("div.thumb", h("div.spin"), msg), h("div.meta", job.params?.prompt || job.type), h("div", { style: { padding: "0 10px 10px" } }, h("div.progress", bar)));
    return { el, msg, bar };
  });
  grid.prepend(...holders.map((x) => x.el));
  grid.querySelector(".empty")?.remove();
  let finished = false;
  track(job, (j) => {
    if (finished) return;
    holders.forEach((x) => {
      x.msg.textContent = j.message || "";
      x.bar.style.width = `${j.progress || 2}%`;
    });
    if (j.status === "done") {
      finished = true;
      const cards = (j.media || []).map((m) => mediaCard(m));
      holders[0].el.replaceWith(...cards);
      holders.slice(1).forEach((x) => x.el.remove());
      onDone?.(j);
    } else if (j.status === "failed") {
      finished = true;
      holders[0].el.replaceWith(h("div.mcard.failed", h("div.thumb", errLine(j.error || "Failed", "span")), h("div.meta", job.type)));
      holders.slice(1).forEach((x) => x.el.remove());
    }
  });
}

export function lightbox(m) {
  const stage = h("div.stage", mediaEl(m, { controls: true, muted: false }));
  const info = h(
    "div.stack",
    h("div.row", h("span.badge", m.kind), h("span.badge", m.source), m.model && h("span.badge.accent", m.model)),
    m.prompt && h("div", h("div.label", "Prompt"), h("div.prompt-box", m.prompt)),
    m.meta?.sentPrompt && m.meta.sentPrompt !== m.prompt && h("div", h("div.label", { title: "Local models follow words literally, so Robin turned your prompt into a clear description first" }, "Sent to the local model"), h("div.prompt-box.small", m.meta.sentPrompt)),
    h("div.small.muted", new Date(m.createdAt).toLocaleString()),
    h(
      "div.stack",
      { style: { gap: "8px" } },
      h("a.btn", { href: m.url, download: `robin-${m.id}.${m.file.split(".").pop()}` }, "⬇ Download"),
      m.prompt && h("button.btn", { onclick: () => (navigator.clipboard.writeText(m.prompt), toast("Prompt copied")) }, "⧉ Copy prompt"),
      m.kind === "image" && h("button.btn", { onclick: () => (close(), ACTIONS.animate?.(m)) }, "▶ Animate to video"),
      m.kind === "image" && h("button.btn", { onclick: () => (close(), ACTIONS.edit?.(m)) }, "✎ Magic edit"),
      m.kind === "image" && h("button.btn", { onclick: () => (close(), ACTIONS.product?.(m)) }, "🛍 Use as product"),
      m.kind === "image" && h("button.btn", { onclick: () => (close(), ACTIONS.actor?.(m)) }, "☺ Save as actor"),
      h("button.btn", { onclick: () => (close(), ACTIONS.chat?.(m)) }, "💬 Ask Robin about it"),
    ),
  );
  const close = openModal("Preview", h("div.lightbox", stage, info), { width: "1100px" });
}

export function copyBtn(text, label = "Copy") {
  return h("button.btn.sm", { onclick: () => (navigator.clipboard.writeText(typeof text === "function" ? text() : text), toast("Copied")) }, "⧉ " + label);
}

// ---------- line icons ----------
const ICONS = {
  home: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  agent: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  studio: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="3"/><path d="M16 10l5-3v10l-5-3z"/>',
  talking: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  product: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  actors: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  editor: '<path d="M4 20L16 8"/><path d="M14 6l4 4"/><path d="M19 3v4M17 5h4M7 3v2M6 4h2"/>',
  lookalike: '<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M16 8V6a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v7a3 3 0 0 0 3 3h2"/>',
  scripts: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  copylab: '<path d="M5 20v-8M10 20V6M15 20v-9M20 20V9"/>',
  flows: '<rect x="3" y="3" width="7" height="6" rx="2"/><rect x="14" y="15" width="7" height="6" rx="2"/><path d="M6.5 9v3a3 3 0 0 0 3 3H14"/>',
  library: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  brands: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  settings: '<path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  create: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.5 2.5M15.2 15.2l2.5 2.5M6.3 17.7l2.5-2.5M15.2 8.8l2.5-2.5"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  scenes: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M3 7l3-4h4l-3 4M10 7l3-4h4l-3 4"/>',
  switch: '<circle cx="8" cy="8" r="3"/><circle cx="16" cy="16" r="3"/><path d="M14 5h5v5M19 5l-5 5M10 19H5v-5M5 19l5-5"/>',
  dub: '<path d="M4 5h8M8 3v2M10 5c-1 4-3 7-6 9M6 9c1 2 3 4 6 5"/><path d="M13 21l4-10 4 10M14.5 17.5h5"/>',
  sound: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  enhance: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>',
  timeline: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M8 4v6M14 4v6M7 14h6M7 17h10"/>',
  discover: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/>',
  xray: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  reviews: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M12 8.5l1.1 2.2 2.4.3-1.8 1.6.5 2.4-2.2-1.2-2.2 1.2.5-2.4-1.8-1.6 2.4-.3z"/>',
  memory: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>',
  usage: '<path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  connect: '<path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5"/>',
};
export function icon(name, size = 18) {
  const span = document.createElement("span");
  span.style.display = "inline-grid";
  span.innerHTML = `<svg class="ico-svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ICONS.home}</svg>`;
  return span.firstChild;
}
