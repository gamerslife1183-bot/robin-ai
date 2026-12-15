// Robin.ai - research suite, scene builder, switch actor, dubbing, sound, enhance, timeline editor, memory, usage, Claude connector.
import { S, BASE, authHeaders, api, h, toast, busy, handoff, go, track, pickMedia, mediaEl, mediaSlot, modelSelect, keyOk, chipGroup, aspectChips, field, mediaCard, jobInto, copyBtn, refreshState, icon } from "./core.js";
import { page, resultsPanel } from "./views.js";

const post = (url, body) => api(url, { body });
const loadInto = (res, query) => api(`/api/media?${query}&limit=24`).then(({ media }) => media.length && res.grid.replaceChildren(...media.map((m) => mediaCard(m))));
const needKey = (p, label) => (keyOk(p) ? null : h("div.badge.accent", { style: { alignSelf: "flex-start", width: "fit-content", display: "inline-block", marginBottom: "10px" } }, `Needs a ${label} key in Settings`));
const actorPicker = (slot) =>
  S.actors.length
    ? h("div.chips", S.actors.map((a) => h("span.chip", { onclick: async () => slot.set((await api(`/api/media?limit=500`)).media.find((m) => m.id === a.mediaId)) }, a.name)))
    : null;

// ---------------------------------------------------------------- research
const humanize = (k) => k.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
function renderValue(v) {
  if (v == null || v === "") return null;
  if (typeof v === "string") return /^https?:\/\//.test(v) ? h("a", { href: v, target: "_blank", rel: "noopener" }, v.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)) : h("span", v);
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x === "string")) return h("ul", { style: { margin: 0, paddingLeft: "18px", lineHeight: 1.7 } }, v.map((x) => h("li", x)));
    return h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" } }, v.map((o) => h("div.flow-step.stack", { style: { gap: "6px" } }, Object.entries(o).map(([k, x]) => (x ? h("div", h("div.small.muted", humanize(k)), renderValue(x)) : null)))));
  }
  if (typeof v === "object") return h("div.stack", { style: { gap: "6px" } }, Object.entries(v).map(([k, x]) => h("div", h("b.small", humanize(k) + ": "), renderValue(x))));
  return h("span", String(v));
}
export function renderReport(r) {
  if (!r) return h("div.empty", "No result");
  const d = r.data;
  const parts = [];
  if (!d) parts.push(h("div.card", h("div.script-text", r.text || "No result")));
  else {
    if (d.summary) parts.push(h("div.hero", { style: { minHeight: "auto", padding: "22px 26px" } }, h("div.live", "Summary"), h("p", { style: { fontSize: "17px", lineHeight: 1.55, margin: "10px 0 0" } }, d.summary)));
    for (const [k, v] of Object.entries(d)) {
      if (k === "summary" || v == null || (Array.isArray(v) && !v.length)) continue;
      const isHooks = /hooks/.test(k) && Array.isArray(v) && v.every((x) => typeof x === "string");
      parts.push(
        h(
          "div.card",
          h("div.row.between", h("h2", { style: { margin: 0 } }, humanize(k)), isHooks ? h("button.btn.sm", { onclick: () => (handoff.set("agent", { text: `Write full UGC scripts for these hooks:\n${v.join("\n")}` }), go("agent")) }, "Turn into scripts") : null),
          h("div", { style: { marginTop: "12px" } }, renderValue(v)),
        ),
      );
    }
  }
  if (r.sources?.length) parts.push(h("div.card", h("h2", "Sources"), h("div.chips", r.sources.map((s) => h("a.chip", { href: s.url, target: "_blank", rel: "noopener", title: s.url }, (s.title || s.url).slice(0, 60))))));
  parts.push(h("div.row", h("button.btn", { onclick: () => (handoff.set("agent", { text: `Use this research to plan our next 3 UGC ads:\n${d?.summary || r.text?.slice(0, 2000)}` }), go("agent")) }, icon("agent", 16), "Plan ads from this with Robin")));
  return h("div.stack", ...parts);
}

const RESEARCH = {
  discover: {
    title: "Discover",
    lead: "Find what's working right now in your niche - trending formats, hooks, angles and sounds, from live web sources.",
    fields: () => {
      const niche = h("input", { type: "text", placeholder: "e.g. clean skincare for teens, protein snacks, dog supplements" });
      const platform = chipGroup(["TikTok", "Instagram Reels", "YouTube Shorts", "Meta Ads"], "TikTok");
      const notes = h("input", { type: "text", placeholder: "optional: audience, country, angle to focus on" });
      return { els: [field("Niche or product", niche), field("Platform", platform), field("Notes", notes)], body: () => ({ niche: niche.value, platform: platform.value, notes: notes.value }) };
    },
  },
  xray: {
    title: "X-ray",
    lead: "See how a competitor acquires customers: offers, funnel, landing pages, messaging angles, creative patterns - and how to beat them.",
    fields: () => {
      const comp = h("input", { type: "text", placeholder: "Competitor brand name" });
      const url = h("input", { type: "url", placeholder: "https://their-site.com (optional)" });
      return { els: [field("Competitor", comp), field("Website", url)], body: () => ({ competitor: comp.value, url: url.value }), valid: () => comp.value.trim() };
    },
  },
  reviews: {
    title: "Review Miner",
    lead: "Mine real customer reviews from across the web: pain points, desires, objections and the exact words customers use - turned into hooks.",
    fields: () => {
      const product = h("input", { type: "text", placeholder: "Product, brand or category (blank = active brand)" });
      const notes = h("input", { type: "text", placeholder: "optional: sources to focus on, competitor products to compare" });
      return { els: [field("Product", product), field("Notes", notes)], body: () => ({ product: product.value, notes: notes.value }) };
    },
  },
};

function researchPage(type) {
  return async (root) => {
    const cfg = RESEARCH[type];
    const out = h("div.stack", h("div.empty", "Run a search - results include live sources. Takes 1-3 minutes."));
    const f = cfg.fields();
    const histEl = h("div.stack", { style: { gap: "6px" } });
    const showHistory = async () => {
      const { items } = await api(`/api/research?type=${type}`);
      histEl.replaceChildren(...(items.length ? items.map((it) => h("div.chat-list-item.row.between", { style: { padding: "8px 10px", borderRadius: "12px", cursor: "pointer", background: "var(--panel2)" }, onclick: () => out.replaceChildren(renderReport(it)) }, h("span.small", Object.values(it.query || {}).filter(Boolean).join(" · ").slice(0, 50) || "Search"), h("span.small.muted", new Date(it.createdAt).toLocaleDateString()))) : [h("div.small.muted", "No past searches")]));
    };
    const run = async (e) => {
      if (f.valid && !f.valid()) return toast("Fill in the required field");
      const { job } = await busy(e.currentTarget, () => post(`/api/research/${type}`, f.body()));
      const bar = h("div", { style: { width: "5%" } });
      const msg = h("div.muted", "Starting…");
      out.replaceChildren(h("div.card.stack", h("div.row", h("span.spin-sm", { style: { borderTopColor: "#fff", borderColor: "rgba(255,255,255,.12)" } }), msg), h("div.progress", bar)));
      track(job, (j) => {
        msg.textContent = j.message || "";
        bar.style.width = `${j.progress}%`;
        if (j.status === "done") out.replaceChildren(renderReport(j.result)), showHistory();
        if (j.status === "failed") out.replaceChildren(h("div.card", h("b", { style: { color: "var(--bad)" } }, "⚠ "), j.error));
      });
    };
    const left = h("div.card.stack", needKey("anthropic", "Claude"), ...f.els, h("button.btn.primary.block", { onclick: run }, icon("search", 16), "Research"), h("hr.sep"), h("h3", "History"), histEl);
    root.append(page(cfg.title, cfg.lead, h("div.split", left, out)));
    showHistory();
  };
}
export const discover = researchPage("discover");
export const xray = researchPage("xray");
export const reviews = researchPage("reviews");

export async function radar(root) {
  const list = h("div.grid.cols-3");
  const detail = h("div.stack");
  const threat = (t) => h("span.badge", { class: t === "high" ? "bad" : t === "medium" ? "accent" : "ok" }, `${t || "?"} threat`);
  const render = async () => {
    await refreshState();
    list.replaceChildren(
      ...(S.competitors?.length
        ? S.competitors.map((c) => {
            const last = c.reports?.[0];
            const scan = async (e) => {
              const { job } = await busy(e.currentTarget, () => post(`/api/competitors/${c.id}/scan`, {}));
              toast(`Scanning ${c.name}… (1-3 min)`);
              track(job, (j) => {
                if (j.status === "done") toast(`${c.name} scan ready`, "ok"), render(), open(c.id);
                if (j.status === "failed") toast(j.error, "bad");
              });
            };
            return h(
              "div.card.stack",
              { style: { gap: "10px" } },
              h("div.row.between", h("b", { style: { fontSize: "16px" } }, c.name), last ? threat(last.data?.threat_level) : h("span.badge", "not scanned")),
              h("div.small.muted", c.website || "no website"),
              h("div.small", last?.data?.summary?.slice(0, 160) || "Run a scan to see their latest offers, ads and moves."),
              h("div.row", h("button.btn.sm.primary", { onclick: scan }, "Scan now"), last ? h("button.btn.sm", { onclick: () => open(c.id) }, "View report") : null, h("button.btn.sm.ghost.danger", { onclick: async () => (await api(`/api/competitors/${c.id}`, { method: "DELETE" }), render()) }, "Remove")),
              c.lastScan ? h("div.small.muted", `Last scan ${new Date(c.lastScan).toLocaleString()}`) : null,
            );
          })
        : [h("div.empty", { style: { gridColumn: "1/-1" } }, "Track competitors to get a daily-style radar of their offers, ads and moves.")]),
    );
  };
  const open = async (id) => {
    const { competitor: c } = await api(`/api/competitors/${id}`);
    const r = c.reports?.[0];
    detail.replaceChildren(h("h2", `${c.name} - latest scan`), r ? renderReport(r) : h("div.empty", "No scans yet"), c.reports?.length > 1 ? h("div.card", h("h3", "Earlier scans"), ...c.reports.slice(1).map((x) => h("div.row.between", { style: { padding: "6px 0", cursor: "pointer" }, onclick: () => detail.replaceChildren(h("h2", `${c.name} - ${new Date(x.at).toLocaleDateString()}`), renderReport(x)) }, h("span.small", x.data?.summary?.slice(0, 90) || "Scan"), h("span.small.muted", new Date(x.at).toLocaleDateString())))) : null);
    detail.scrollIntoView({ behavior: "smooth" });
  };
  const name = h("input", { type: "text", placeholder: "Competitor name" });
  const site = h("input", { type: "url", placeholder: "https://…" });
  const notes = h("input", { type: "text", placeholder: "What to watch (optional)" });
  const add = h("div.card", h("div.row", { style: { alignItems: "end" } }, h("div.field", { style: { flex: 1 } }, h("label", "Name"), name), h("div.field", { style: { flex: 1 } }, h("label", "Website"), site), h("div.field", { style: { flex: 1.4 } }, h("label", "Notes"), notes), h("button.btn.primary", { onclick: async () => { if (!name.value.trim()) return toast("Add a name"); await post("/api/competitors", { name: name.value, website: site.value, notes: notes.value }); name.value = site.value = notes.value = ""; render(); } }, icon("plus", 16), "Track")));
  root.append(page("Radar", "Keep tabs on competitors. Each scan searches the web for their newest offers, ads, launches and review shifts, and tells you what changed and how to respond.", needKey("anthropic", "Claude"), add, h("div", { style: { height: "16px" } }), list, h("div", { style: { height: "16px" } }), detail));
  render();
}

// ---------------------------------------------------------------- scene builder
export function scenes(root) {
  const res = resultsPanel("Scenes & clips");
  const idea = h("textarea", { placeholder: "e.g. Tired mom discovers our cold brew pods - morning chaos → first sip → calm, productive day. End on product shot." });
  const count = chipGroup([3, 4, 5, 6].map((n) => [n, `${n} scenes`]), 4);
  const actor = mediaSlot({ label: "Actor (optional)" });
  const product = mediaSlot({ label: "Product (optional)" });
  const aspect = aspectChips("9:16", ["9:16", "1:1", "16:9"]);
  const imageModel = modelSelect("image", "", (m) => m.refs || !m.provider.startsWith("local"));
  const videoModel = modelSelect("video", "", (m) => m.i2v);
  const dur = chipGroup([[5, "5s"], [8, "8s"], [10, "10s"]], 5);
  const board = h("div.stack", h("div.empty", "Plan the scenes, edit anything, then generate."));
  let plan = null;
  const sceneCard = (s, i) => {
    const ip = h("textarea", { style: { minHeight: "70px" } }, s.image_prompt || "");
    const mp = h("textarea", { style: { minHeight: "50px" } }, s.motion_prompt || "");
    const line = h("input", { type: "text", value: s.line || "", placeholder: "Spoken line (optional)" });
    ip.oninput = () => (s.image_prompt = ip.value);
    mp.oninput = () => (s.motion_prompt = mp.value);
    line.oninput = () => (s.line = line.value);
    return h("div.flow-step.stack", { style: { gap: "8px" } }, h("div.row", h("span.num", i + 1), h("b", s.name || `Scene ${i + 1}`), s.on_screen_text ? h("span.badge", `“${s.on_screen_text}”`) : null), field("Keyframe", ip), field("Motion", mp), field("Line", line));
  };
  const renderBoard = () => board.replaceChildren(h("div.row.between", h("h2", { style: { margin: 0 } }, plan.title || "Storyboard"), h("div.row", h("button.btn", { onclick: (e) => generate(e, false) }, "Keyframes only"), h("button.btn.primary", { onclick: (e) => generate(e, true) }, "Generate full video"))), ...plan.scenes.map(sceneCard));
  const doPlan = async (e) => {
    if (!idea.value.trim()) return toast("Describe the ad idea");
    plan = await busy(e.currentTarget, () => post("/api/scenes/plan", { idea: idea.value, scenes: count.value, seconds: dur.value, actorId: actor.value?.id, productId: product.value?.id }));
    renderBoard();
  };
  const generate = async (e, animate) => {
    const { job } = await busy(e.currentTarget, () => post("/api/scenes/build", { scenes: plan.scenes, actorId: actor.value?.id, productId: product.value?.id, aspect: aspect.value, imageModel: imageModel.value || undefined, videoModel: videoModel.value || undefined, duration: dur.value, animate, title: plan.title }));
    jobInto(res.grid, job);
    toast(animate ? "Generating keyframes, then animating each scene - this takes a few minutes." : "Drawing keyframes…");
  };
  const left = h("div.card.stack", needKey("anthropic", "Claude"), field("Ad idea", idea), field("Scenes", count), h("div.grid.cols-2", field("Actor", actor), field("Product", product)), actorPicker(actor), field("Format", aspect), field("Keyframe model", imageModel), field("Video model", videoModel, "image-to-video"), field("Clip length", dur), h("button.btn.primary.block", { onclick: doPlan }, "Plan scenes with Claude"));
  root.append(page("Scene Builder", "Turn one idea into a multi-scene ad: Claude storyboards it, every scene gets a keyframe with the same actor and product, then each is animated and stitched.", h("div.split", left, h("div.stack", h("div.card", board), res.el))));
  loadInto(res, "source=scene-builder");
}

// ---------------------------------------------------------------- switch actor
export function switchActor(root) {
  const res = resultsPanel("Swapped videos");
  const video = mediaSlot({ label: "Original video", kind: "video" });
  const actor = mediaSlot({ label: "New actor image" });
  const model = h("input", { type: "text", value: "fal:fal-ai/wan/v2.2-14b/animate/replace" });
  const prompt = h("input", { type: "text", placeholder: "optional: extra direction" });
  const left = h(
    "div.card.stack",
    needKey("fal", "fal.ai"),
    field("Video", video, "a winning ad or any talking clip"),
    field("Actor", actor),
    actorPicker(actor),
    field("Prompt", prompt),
    field("Model", model, "any fal character-replace model"),
    h("button.btn.primary.block", { onclick: async (e) => { if (!video.value || !actor.value) return toast("Add a video and an actor"); const { job } = await busy(e.currentTarget, () => post("/api/switch-actor", { videoId: video.value.id, actorId: actor.value.id, model: model.value, prompt: prompt.value })); jobInto(res.grid, job); } }, "Switch actor"),
  );
  root.append(page("Switch Actor", "Keep a video's motion, timing and voice - swap in a different person. Great for testing the same ad with different creators.", h("div.split", left, res.el)));
  loadInto(res, "source=switch-actor");
}

// ---------------------------------------------------------------- dubbing
export function dub(root) {
  const res = resultsPanel("Dubbed videos");
  const video = mediaSlot({ label: "Talking video", kind: "video" });
  const langs = ["Spanish", "French", "German", "Portuguese", "Italian", "Hindi", "Arabic", "Japanese", "Korean", "Chinese", "Dutch", "Turkish"];
  const lang = chipGroup(langs, "Spanish");
  const tts = modelSelect("tts", "");
  const voice = h("input", { type: "text", placeholder: "voice (blank = default)" });
  const lips = h("input", { type: "checkbox", checked: true });
  const left = h(
    "div.card.stack",
    needKey("openai", "OpenAI (transcription)"),
    field("Video", video),
    field("Language", lang),
    field("Voice model", tts, "ElevenLabs Multilingual sounds most native"),
    field("Voice", voice),
    h("label.toggle", lips, "Lip-sync the mouth to the new language (fal.ai)"),
    h("button.btn.primary.block", { onclick: async (e) => { if (!video.value) return toast("Add a video"); const { job } = await busy(e.currentTarget, () => post("/api/dub", { videoId: video.value.id, language: lang.value, ttsModel: tts.value || undefined, voice: voice.value || undefined, lipsync: lips.checked })); jobInto(res.grid, job, { count: 2 }); } }, "Dub video"),
  );
  root.append(page("Dubbing", "Translate a talking video into another language: transcribe, translate naturally with Claude, re-voice, and lip-sync.", h("div.split", left, res.el)));
  loadInto(res, "source=dub");
}

// ---------------------------------------------------------------- sound
export function sound(root) {
  const res = resultsPanel("Audio");
  const tabs = ["voiceover", "sfx", "music", "auto", "mix"];
  const names = { voiceover: "Voiceover", sfx: "Sound FX", music: "Music", auto: "Auto-sound video", mix: "Add to video" };
  let tab = "voiceover";
  const body = h("div.stack");
  const tabEl = h("div.tabs");
  const renderTabs = () => tabEl.replaceChildren(...tabs.map((t) => h("span.tab", { class: t === tab ? "on" : "", onclick: () => ((tab = t), renderTabs(), renderBody()) }, names[t])));
  const go2 = (url, payload, count = 1) => async (e) => {
    const b = payload();
    if (!b) return;
    const { job } = await busy(e.currentTarget, () => post(url, b));
    jobInto(res.grid, job, { count });
  };
  const renderBody = () => {
    if (tab === "voiceover") {
      const text = h("textarea", { placeholder: "What should the voice say? [excited] tags work with ElevenLabs v3." });
      const model = modelSelect("tts", "");
      const voice = h("input", { type: "text", placeholder: "voice name or ElevenLabs voice id (blank = default)" });
      body.replaceChildren(field("Script", text), field("Voice model", model), field("Voice", voice), h("button.btn.primary.block", { onclick: go2("/api/sound/voiceover", () => (text.value.trim() ? { text: text.value, model: model.value || undefined, voice: voice.value || undefined } : toast("Write the script"))) }, "Record voiceover"));
    } else if (tab === "sfx") {
      const p = h("input", { type: "text", placeholder: "e.g. crisp soda can opening, fizz" });
      const sec = h("input", { type: "number", value: 3, min: 1, max: 22 });
      body.replaceChildren(needKey("elevenlabs", "ElevenLabs"), field("Sound", p), h("div.chips", ["whoosh transition", "phone notification ding", "camera shutter", "crowd gasps", "pop", "cash register"].map((q) => h("span.chip", { onclick: () => (p.value = q) }, q))), field("Seconds", sec), h("button.btn.primary.block", { onclick: go2("/api/sound/sfx", () => (p.value.trim() ? { prompt: p.value, seconds: Number(sec.value) } : toast("Describe the sound"))) }, "Generate sound"));
    } else if (tab === "music") {
      const p = h("input", { type: "text", placeholder: "e.g. upbeat lo-fi beat for a morning routine TikTok, no vocals" });
      const sec = h("input", { type: "number", value: 30, min: 10, max: 180 });
      body.replaceChildren(needKey("elevenlabs", "ElevenLabs"), field("Music", p), h("div.chips", ["trendy upbeat pop, no vocals", "chill lo-fi hip hop", "cinematic build-up", "funky bass groove", "soft acoustic guitar"].map((q) => h("span.chip", { onclick: () => (p.value = q) }, q))), field("Seconds", sec), h("button.btn.primary.block", { onclick: go2("/api/sound/music", () => (p.value.trim() ? { prompt: p.value, seconds: Number(sec.value) } : toast("Describe the music"))) }, "Compose music"));
    } else if (tab === "auto") {
      const v = mediaSlot({ label: "Silent video", kind: "video" });
      const p = h("input", { type: "text", placeholder: "optional hint: kitchen sounds, coffee pouring" });
      body.replaceChildren(needKey("fal", "fal.ai"), field("Video", v), field("Hint", p), h("button.btn.primary.block", { onclick: go2("/api/sound/auto", () => (v.value ? { videoId: v.value.id, prompt: p.value } : toast("Add a video"))) }, "Add matching sound"));
    } else {
      const v = mediaSlot({ label: "Video", kind: "video" });
      const a = mediaSlot({ label: "Music / voice", kind: "audio" });
      const vol = h("input", { type: "range", min: 0.05, max: 1, step: 0.05, value: 0.25 });
      const rep = h("input", { type: "checkbox" });
      body.replaceChildren(h("div.grid.cols-2", field("Video", v), field("Audio", a)), field("Music volume", vol), h("label.toggle", rep, "Replace the original audio instead of mixing"), h("button.btn.primary.block", { onclick: go2("/api/sound/mix", () => (v.value && a.value ? { videoId: v.value.id, audioId: a.value.id, volume: Number(vol.value), replace: rep.checked } : toast("Add a video and audio"))) }, "Mix"));
    }
  };
  renderTabs();
  renderBody();
  root.append(page("Sound", "Voiceovers, sound effects, music, AI foley for silent clips, and mixing a soundtrack under any video.", h("div.split", h("div.card.stack", tabEl, body), res.el)));
  api("/api/media?kind=audio&limit=24").then(({ media }) => media.length && res.grid.replaceChildren(...media.map((m) => mediaCard(m))));
}

// ---------------------------------------------------------------- enhance
export function enhanceMedia(root) {
  const res = resultsPanel("Enhanced");
  const src = mediaSlot({ label: "Image or video", kind: "any" });
  const tool = chipGroup([["upscale", "Upscale image 2×"], ["remove-bg", "Remove background"], ["video-upscale", "Upscale video 2×"], ["captions", "Auto captions"]], "upscale", { onChange: () => (capRow.style.display = tool.value === "captions" ? "" : "none") });
  const style = chipGroup([["bold", "Bold white"], ["yellow", "Bold yellow"], ["box", "Boxed"], ["minimal", "Minimal"]], "bold");
  const words = chipGroup([[2, "2 words"], [3, "3"], [4, "4"], [6, "6"]], 3);
  const capRow = h("div.stack", { style: { display: "none" } }, field("Caption style", style), field("Words per caption", words));
  const left = h(
    "div.card.stack",
    field("Media", src),
    field("Tool", tool),
    capRow,
    h("div.small.muted", "Upscale, background removal and video upscale run on fal.ai. Captions use OpenAI transcription + ffmpeg."),
    h("button.btn.primary.block", {
      onclick: async (e) => {
        if (!src.value) return toast("Add media");
        const t = tool.value;
        if ((t === "video-upscale" || t === "captions") && src.value.kind !== "video") return toast("Pick a video for this tool");
        if ((t === "upscale" || t === "remove-bg") && src.value.kind !== "image") return toast("Pick an image for this tool");
        const { job } = await busy(e.currentTarget, () => (t === "captions" ? post("/api/captions", { videoId: src.value.id, style: style.value, words: words.value }) : post("/api/enhance-media", { mediaId: src.value.id, tool: t })));
        jobInto(res.grid, job);
      },
    }, "Run"),
  );
  root.append(page("Enhance", "Finishing tools: upscale, cut out backgrounds, sharpen videos and burn TikTok-style captions.", h("div.split", left, res.el)));
}

// ---------------------------------------------------------------- timeline editor
export async function timeline(root) {
  let project = null;
  const listEl = h("div.stack", { style: { gap: "6px" } });
  const editor = h("div.stack");
  const out = resultsPanel("Exports");
  let mediaCache = [];
  const media = (id) => mediaCache.find((m) => m.id === id);
  const refreshMedia = async () => (mediaCache = (await api("/api/media?limit=2000")).media);
  const save = async () => (project = (await post("/api/projects", project)).project);

  const renderList = async () => {
    await refreshState();
    listEl.replaceChildren(
      h("button.btn.primary.block", { onclick: async () => ((project = (await post("/api/projects", { name: `Edit ${S.projects.length + 1}`, aspect: "9:16", clips: [] })).project), renderList(), renderEditor()) }, icon("plus", 16), "New edit"),
      ...S.projects.map((p) => h("div.row.between", { style: { padding: "9px 12px", borderRadius: "12px", cursor: "pointer", background: project?.id === p.id ? "#34343a" : "var(--panel2)", boxShadow: project?.id === p.id ? "inset 0 0 0 1px var(--line2)" : "none" }, onclick: async () => ((project = (await api(`/api/projects/${p.id}`)).project), renderList(), renderEditor()) }, h("span", p.name), h("span.small.muted", `${p.clips} clips`))),
    );
  };

  const clipCard = (c, i) => {
    const m = media(c.mediaId);
    const move = (d) => async () => {
      const j = i + d;
      if (j < 0 || j >= project.clips.length) return;
      [project.clips[i], project.clips[j]] = [project.clips[j], project.clips[i]];
      await save();
      renderEditor();
    };
    const num = (key, ph) => {
      const el = h("input", { type: "number", step: 0.1, min: 0, value: c[key] ?? "", placeholder: ph, style: { padding: "7px 9px", fontSize: "12px" } });
      el.onchange = () => ((c[key] = el.value === "" ? undefined : Number(el.value)), save());
      return el;
    };
    const text = h("input", { type: "text", value: c.text || "", placeholder: "Text overlay (optional)", style: { padding: "7px 9px", fontSize: "12px" } });
    text.onchange = () => ((c.text = text.value), save());
    return h(
      "div.mcard",
      { style: { width: "190px", flex: "none" } },
      h("div.thumb", { style: { aspectRatio: "9/12" } }, m ? mediaEl(m) : h("div.audio-ico", "?")),
      h("div.stack", { style: { gap: "6px", padding: "4px 10px 10px" } },
        h("div.row.between", h("b.small", `${i + 1}. ${m?.kind || "missing"}`), h("div.row", { style: { gap: "2px" } }, h("button.btn.sm.ghost", { onclick: move(-1), title: "Move left" }, "←"), h("button.btn.sm.ghost", { onclick: move(1), title: "Move right" }, "→"), h("button.btn.sm.ghost.danger", { onclick: async () => (project.clips.splice(i, 1), await save(), renderEditor()), title: "Remove" }, "✕"))),
        m?.kind === "image" ? h("div.row", { style: { flexWrap: "nowrap" } }, h("span.small.muted", "Show for"), num("duration", "3"), h("span.small.muted", "s")) : h("div.row", { style: { flexWrap: "nowrap", gap: "4px" } }, num("start", "start"), h("span.small.muted", "→"), num("end", "end")),
        text,
      ),
    );
  };

  const renderEditor = async () => {
    if (!project) return editor.replaceChildren(h("div.empty", "Create or open an edit. Add clips from your library, trim them, add text, music and captions, then export an MP4."));
    await refreshMedia();
    const name = h("input", { type: "text", value: project.name, style: { fontFamily: "var(--serif)", fontSize: "26px", background: "transparent", boxShadow: "none", padding: "0" } });
    name.onchange = () => ((project.name = name.value), save(), renderList());
    const aspect = aspectChips(project.aspect, ["9:16", "1:1", "4:5", "16:9"]);
    aspect.el.addEventListener("click", () => ((project.aspect = aspect.value), save()));
    const music = mediaSlot({ label: "Music track", kind: "audio", value: project.musicId ? media(project.musicId) : null, onChange: (m) => ((project.musicId = m?.id || null), save()) });
    const vol = h("input", { type: "range", min: 0.05, max: 1, step: 0.05, value: project.musicVolume ?? 0.2 });
    vol.onchange = () => ((project.musicVolume = Number(vol.value)), save());
    const auto = h("input", { type: "checkbox", checked: !!project.autoCaptions });
    auto.onchange = () => ((project.autoCaptions = auto.checked), save());
    const capStyle = chipGroup([["bold", "Bold white"], ["yellow", "Bold yellow"], ["box", "Boxed"], ["minimal", "Minimal"]], project.captionStyle || "bold", { onChange: (v) => ((project.captionStyle = v), save()) });
    const capText = h("textarea", { placeholder: "Captions, one per line: 0.0-1.5 This changed my mornings", style: { minHeight: "90px", fontFamily: "ui-monospace, monospace", fontSize: "12px" } }, (project.captions || []).map((c) => `${(+c.start).toFixed(1)}-${(+c.end).toFixed(1)} ${c.text}`).join("\n"));
    capText.onchange = () => {
      project.captions = capText.value.split("\n").map((l) => l.match(/^\s*([\d.]+)\s*-\s*([\d.]+)\s+(.+)$/)).filter(Boolean).map((m) => ({ start: +m[1], end: +m[2], text: m[3] }));
      save();
    };
    const lane = h("div.row", { style: { flexWrap: "nowrap", overflowX: "auto", gap: "12px", padding: "4px 2px 10px", alignItems: "stretch" } },
      ...project.clips.map(clipCard),
      h("div.slot", { style: { width: "160px", flex: "none", minHeight: "260px" }, onclick: async () => { const m = await pickMedia({ kind: "any", title: "Add a clip" }); if (!m) return; if (m.kind === "audio") (project.musicId = m.id), toast("Added as the music track"); else project.clips.push({ mediaId: m.id, duration: m.kind === "image" ? 3 : undefined }); await save(); renderEditor(); renderList(); } }, h("div", h("div", { style: { fontSize: "26px" } }, "+"), "Add clip")),
    );
    const exportBtn = h("button.btn.primary", { onclick: async (e) => { if (!project.clips.length) return toast("Add clips first"); await save(); const { job } = await busy(e.currentTarget, () => post(`/api/projects/${project.id}/export`, {})); jobInto(out.grid, job, { onDone: async () => { project = (await api(`/api/projects/${project.id}`)).project; renderEditor(); } }); } }, "Export MP4");
    const note = h("input", { type: "text", placeholder: "Tell Robin what to change, e.g. cut the intro to 1.5s, add a hook text on clip 1, captions in yellow" });
    const applyNote = async (e) => {
      if (!note.value.trim()) return;
      project = (await busy(e.currentTarget, () => post(`/api/projects/${project.id}/instruct`, { instruction: note.value }))).project;
      note.value = "";
      toast("Edit applied", "ok");
      renderEditor();
      renderList();
    };
    note.onkeydown = (e) => e.key === "Enter" && applyNote({ currentTarget: e.target });
    const autoBtn = h("button.btn", { onclick: async (e) => { if (!project.clips.length) return toast("Add clips first, then Robin can cut them"); project = (await busy(e.currentTarget, () => post("/api/projects/auto-edit", { projectId: project.id, goal: note.value }))).project; toast("Rough cut ready", "ok"); renderEditor(); renderList(); } }, icon("agent", 16), "Auto-edit");
    editor.replaceChildren(
      h("div.card.stack", h("div.row.between", name, h("div.row", aspect.el, autoBtn, exportBtn)), h("div.row", { style: { flexWrap: "nowrap" } }, note, h("button.btn.sm", { onclick: applyNote }, "Apply")), h("h3", { style: { margin: 0 } }, "Timeline"), lane),
      h("div.grid.cols-2",
        h("div.card.stack", h("h3", { style: { margin: 0 } }, "Music"), music.el, field("Music volume", vol)),
        h("div.card.stack", h("h3", { style: { margin: 0 } }, "Captions"), h("label.toggle", auto, "Auto-caption on export (transcribes the voice)"), field("Style", capStyle), field("Or write / edit captions", capText, "seconds"), project.captions?.length ? h("div.row", copyBtn(project.captions.map((c, i) => `${i + 1}\n${c.start} --> ${c.end}\n${c.text}\n`).join("\n"), "Copy as SRT")) : null),
      ),
    );
  };

  root.append(page("Editor", "A simple timeline: drop in clips and images, trim, add text overlays, music and captions, and export a finished MP4 - all on your PC with ffmpeg.", S.ffmpeg ? null : h("div.badge.bad", "ffmpeg not found - install it to export (winget install Gyan.FFmpeg)"), h("div.chat-wrap", { style: { height: "auto", gridTemplateColumns: "230px minmax(0,1fr)" } }, h("div.chat-list", { style: { alignSelf: "start" } }, listEl), h("div.stack", editor, out.el))));
  await renderList();
  if (S.projects[0]) project = (await api(`/api/projects/${S.projects[0].id}`)).project;
  renderList();
  renderEditor();
  api("/api/media?source=timeline&limit=12").then(({ media }) => media.length && out.grid.replaceChildren(...media.map((m) => mediaCard(m))));
}

// ---------------------------------------------------------------- memory & skills
export async function memory(root) {
  await refreshState();
  const memList = h("div.stack", { style: { gap: "8px" } });
  const skillList = h("div.grid.cols-2");
  const renderMem = () => memList.replaceChildren(...(S.memories.length ? S.memories.map((m) => h("div.row.between", { style: { padding: "10px 14px", background: "var(--panel2)", borderRadius: "14px", flexWrap: "nowrap" } }, h("span", m.text), h("button.btn.sm.ghost.danger", { onclick: async () => ((S.memories = (await api(`/api/memories/${m.id}`, { method: "DELETE" })).memories), renderMem()) }, "Forget"))) : [h("div.small.muted", "Nothing yet. Tell Robin “remember that…” in chat, or add one here.")]));
  const memIn = h("input", { type: "text", placeholder: "e.g. Our hero actor is Mia. Never show alcohol. Always end with “link in bio”." });
  const addMem = async () => { if (!memIn.value.trim()) return; S.memories = (await post("/api/memories", { text: memIn.value })).memories; memIn.value = ""; renderMem(); };
  memIn.onkeydown = (e) => e.key === "Enter" && addMem();
  const editSkill = (s = {}) => {
    const name = h("input", { type: "text", value: s.name || "", placeholder: "short-name" });
    const desc = h("input", { type: "text", value: s.description || "", placeholder: "What it does" });
    const ins = h("textarea", { placeholder: "Step-by-step instructions Robin follows when this skill is used", style: { minHeight: "120px" } }, s.instructions || "");
    return h("div.card.stack", h("h3", s.id ? "Edit skill" : "New skill"), field("Name", name, "use it with /name in chat"), field("Description", desc), field("Instructions", ins), h("div.row", h("button.btn.primary", { onclick: async () => { try { S.skills = (await post("/api/skills", { id: s.id, name: name.value, description: desc.value, instructions: ins.value })).skills; renderSkills(); toast("Skill saved", "ok"); } catch (e) { toast(e.message, "bad"); } } }, "Save skill")));
  };
  const formHolder = h("div");
  const renderSkills = () => {
    const have = new Set(S.skills.map((s) => s.name));
    skillList.replaceChildren(
      ...S.skills.map((s) => h("div.card.stack", { style: { gap: "8px" } }, h("div.row.between", h("b", `/${s.name}`), h("div.row", h("button.btn.sm", { onclick: () => (handoff.set("agent", { text: `/${s.name} `, hold: true }), go("agent")) }, "Use"), h("button.btn.sm.ghost", { onclick: () => formHolder.replaceChildren(editSkill(s)) }, "Edit"), h("button.btn.sm.ghost.danger", { onclick: async () => ((S.skills = (await api(`/api/skills/${s.id}`, { method: "DELETE" })).skills), renderSkills()) }, "Delete"))), h("div.small.muted", s.description), h("div.small", { style: { whiteSpace: "pre-wrap", color: "var(--muted)" } }, s.instructions.slice(0, 220)))),
      ...S.starterSkills.filter((s) => !have.has(s.name)).map((s) => h("div.card.stack", { style: { gap: "8px", background: "var(--panel2)" } }, h("div.row.between", h("b", `/${s.name}`), h("span.badge.accent", "starter")), h("div.small.muted", s.description), h("button.btn.sm", { style: { alignSelf: "flex-start" }, onclick: async () => ((S.skills = (await post("/api/skills", s)).skills), renderSkills()) }, icon("plus", 14), "Add skill"))),
    );
  };
  renderMem();
  renderSkills();
  root.append(
    page(
      "Memory & Skills",
      "Memories are facts Robin always keeps in mind across every tool. Skills are reusable recipes Robin follows when you type /name in chat.",
      h("div.card.stack", h("h2", { style: { margin: 0 } }, "Memories"), h("div.row", { style: { flexWrap: "nowrap" } }, memIn, h("button.btn.primary", { onclick: addMem }, "Remember")), memList),
      h("div.row.between", { style: { margin: "26px 0 12px" } }, h("h2", { style: { margin: 0 } }, "Skills"), h("button.btn", { onclick: () => formHolder.replaceChildren(editSkill()) }, icon("plus", 16), "New skill")),
      formHolder,
      h("div", { style: { height: "12px" } }),
      skillList,
    ),
  );
}

// ---------------------------------------------------------------- usage
export async function usage(root) {
  let days = 30;
  const body = h("div.stack");
  const money = (n) => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`;
  const render = async () => {
    const u = await api(`/api/usage?days=${days}`);
    const dayKeys = Array.from({ length: Math.min(days, 30) }, (_, i) => new Date(Date.now() - (Math.min(days, 30) - 1 - i) * 864e5).toISOString().slice(0, 10));
    const max = Math.max(0.01, ...dayKeys.map((d) => u.daily[d] || 0));
    const table = (rows, label) => h("table.t", h("thead", h("tr", h("th", label), h("th", "Uses"), h("th", { style: { textAlign: "right" } }, "Est. cost"))), h("tbody", rows.length ? rows.map((r) => h("tr", h("td", r.key || "-"), h("td.muted", r.count), h("td", { style: { textAlign: "right", fontWeight: 600 } }, money(r.cost)))) : h("tr", h("td", { colspan: 3 }, h("div.small.muted", "No usage yet")))));
    body.replaceChildren(
      h("div.grid.cols-3",
        h("div.card.stat-card", h("div.row.between", h("span.ico-wrap", icon("chart")), h("span.small.muted", `Last ${days} days`)), h("div.big", money(u.total)), h("div.small.muted", "estimated spend across providers")),
        h("div.card.stat-card", h("div.row.between", h("span.ico-wrap", icon("studio")), h("span.small.muted", "Generations")), h("div.big", u.count), h("div.small.muted", "API calls & renders logged")),
        h("div.card.stat-card", h("div.row.between", h("span.ico-wrap", icon("agent")), h("span.small.muted", "Top provider")), h("div.big", { style: { fontSize: "40px" } }, u.byProvider[0]?.key || "-"), h("div.small.muted", u.byProvider[0] ? money(u.byProvider[0].cost) : "nothing yet")),
      ),
      h("div.card", h("h2", "Daily spend"), h("div.row", { style: { alignItems: "end", gap: "6px", height: "160px", flexWrap: "nowrap" } }, ...dayKeys.map((d) => h("div", { title: `${d}: ${money(u.daily[d] || 0)}`, style: { flex: 1, height: `${Math.max(2, ((u.daily[d] || 0) / max) * 100)}%`, background: u.daily[d] ? "linear-gradient(180deg,#ff8a5c,#ff6b3d)" : "var(--panel3)", borderRadius: "8px 8px 4px 4px" } })))),
      h("div.grid.cols-2", h("div.card", h("h2", "By provider"), table(u.byProvider, "Provider")), h("div.card", h("h2", "By model"), table(u.byModel, "Model"))),
      h("div.small.muted", "Costs are estimates from public list prices (Claude uses real token counts). Check each provider's dashboard for exact billing."),
    );
  };
  const range = chipGroup([[7, "7 days"], [30, "30 days"], [90, "90 days"]], 30, { onChange: (v) => ((days = v), render()) });
  root.append(page("Usage", "What you're spending across Claude, Google, OpenAI, fal.ai, Replicate and ElevenLabs.", h("div", { style: { marginBottom: "16px" } }, range.el), body));
  render();
}

// ---------------------------------------------------------------- Claude connector
export function connect(root) {
  const rm = S.remote || {};
  const url = `${rm.url || BASE || location.origin}/mcp`;
  const tok = rm.mcpToken;
  const cli = tok ? `claude mcp add --transport http robin ${url} --header "Authorization: Bearer ${tok}"` : `claude mcp add --transport http robin ${url}`;
  const desktop = JSON.stringify({ mcpServers: { robin: { command: "npx", args: tok ? ["-y", "mcp-remote", url, "--header", `Authorization: Bearer ${tok}`] : ["-y", "mcp-remote", url] } } }, null, 2);
  const status = h("span.badge", "not tested");
  const tools = h("div.chips");
  const test = async (e) => {
    await busy(e.currentTarget, async () => {
      const r = await fetch(`${BASE}/mcp`, { method: "POST", headers: { "content-type": "application/json", ...authHeaders() }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }).then((x) => x.json());
      status.className = "badge ok";
      status.textContent = `working · ${r.result.tools.length} tools`;
      tools.replaceChildren(...r.result.tools.map((t) => h("span.chip", { title: t.description }, t.name)));
    });
  };
  const code = (s) => h("pre.prompt-box", { style: { color: "var(--text)", fontSize: "12.5px", whiteSpace: "pre-wrap", margin: 0 } }, s);
  root.append(
    page(
      "Connect Claude",
      "Use Robin from Claude Desktop or Claude Code: Claude can generate images and videos, build scenes, caption and dub straight into your Robin library.",
      h("div.grid.cols-2",
        h("div.card.stack", h("div.row.between", h("h2", { style: { margin: 0 } }, "Claude Code"), h("span.badge.ok", "1 command")), h("div.small.muted", "Run this once in a terminal:"), code(cli), h("div.row", copyBtn(cli, "Copy command"))),
        h("div.card.stack", h("div.row.between", h("h2", { style: { margin: 0 } }, "Claude Desktop"), h("span.badge", "needs Node.js")), h("div.small.muted", "Settings → Developer → Edit Config, add this to claude_desktop_config.json, then restart Claude Desktop:"), code(desktop), h("div.row", copyBtn(desktop, "Copy config"))),
      ),
      h("div.card.stack", { style: { marginTop: "16px" } }, h("div.row.between", h("h2", { style: { margin: 0 } }, "Connector status"), h("div.row", status, h("button.btn.sm", { onclick: test }, "Test"))), h("div.small.muted", tok ? `Endpoint: ${url} - reachable from anywhere, protected by your secret token (it's inside the command above, so treat it like a password).` : `Endpoint: ${url} - only reachable from this computer while Robin is running.`), tools),
    ),
  );
}
