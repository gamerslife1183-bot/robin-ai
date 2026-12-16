// Video tools (extend/merge/bg removal), voice-driven talking actors, actor blasts, carousels,
// timeline auto-edit, and node-canvas flows.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { llm, genImage, genVideo, tts, lipsync, startJob } from "./engine.js";
import { readMedia, getMedia, getConfig, getDb, saveDb, uid, MEDIA_DIR } from "./store.js";
import { extractJson } from "./util.js";
import { splitModel, MODELS } from "./models.js";
import * as fal from "../providers/fal.js";
import * as elevenlabs from "../providers/elevenlabs.js";
import { ffmpegAvailable } from "./features.js";
import { renderTimeline } from "./extras.js";

const UGC = "Authentic UGC look: phone camera, natural light, real skin texture, casual real-life setting, no text overlays, no watermark.";
const ff = () => getConfig().local.ffmpegPath || "ffmpeg";
const probe = () => ff().replace(/ffmpeg(\.exe)?$/i, "ffprobe$1");
const mpath = (id) => path.join(MEDIA_DIR, getMedia(id).file);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "robin-"));
function run(args, opts = {}) {
  if (!ffmpegAvailable()) throw new Error("This needs ffmpeg. Install it (winget install Gyan.FFmpeg) or set its path in Settings.");
  const r = spawnSync(ff(), ["-y", "-hide_banner", "-loglevel", "error", ...args], { timeout: 600000, maxBuffer: 64 * 1024 * 1024, ...opts });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${(r.stderr?.toString() || "").slice(-500)}`);
}
const seconds = (id) => Number(spawnSync(probe(), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mpath(id)], { timeout: 20000 }).stdout?.toString().trim()) || 0;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ======================= Video tools =======================
// Extend: take the last frame, animate a continuation from it, then join both parts.
export function extendVideo({ videoId, prompt = "", model, duration = 8, aspect = "9:16" }) {
  return startJob("extend", { videoId, model, duration }, async (ctx) => {
    ctx.progress(4, "Grabbing the last frame…");
    const dir = tmp();
    const frame = path.join(dir, "last.png");
    run(["-sseof", "-0.1", "-i", mpath(videoId), "-frames:v", "1", "-update", "1", frame]);
    const img = { mime: "image/png", base64: fs.readFileSync(frame).toString("base64"), file: "last.png" };
    const orig = getMedia(videoId);
    const v = await genVideo({ model, aspect, duration, image: img, prompt: `Continue this exact shot seamlessly from this frame: same person, setting, lighting and camera. ${prompt || "The action continues naturally."}`, onProgress: (p, m) => ctx.progress(5 + p * 0.8, m) });
    const part = ctx.save(v.buffer, v.mime, { prompt: prompt || "Extension", model: model || getConfig().defaults.video, source: "extend-part", seconds: duration, meta: { from: videoId } });
    ctx.progress(90, "Joining…");
    ctx.save(renderTimeline({ aspect, clips: [{ mediaId: videoId }, { mediaId: part.id }] }), "video/mp4", { prompt: `${orig?.prompt || "Video"} (extended)`, model: "ffmpeg", source: "extend", meta: { from: videoId } });
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

export function mergeVideos({ mediaIds = [], aspect = "9:16" }) {
  if (mediaIds.length < 2) throw new Error("Pick at least two clips to merge.");
  return startJob("merge", { count: mediaIds.length }, async (ctx) => {
    ctx.progress(20, "Merging…");
    ctx.save(renderTimeline({ aspect, clips: mediaIds.map((id) => ({ mediaId: id })) }), "video/mp4", { prompt: `Merged ${mediaIds.length} clips`, model: "ffmpeg", source: "merge", meta: { clips: mediaIds } });
  });
}

export function removeVideoBg({ videoId, model = "fal:fal-ai/ben/v2/video" }) {
  return startJob("video-bg", { videoId, model }, async (ctx) => {
    const { model: endpoint } = splitModel(model);
    ctx.progress(5, "Uploading…");
    const v = await fal.generic(endpoint, { video_url: await fal.fileUrl(readMedia(videoId)) }, "video", ctx.progress, "Background removal");
    ctx.save(v.buffer, v.mime, { prompt: "Background removed", model, source: "video-bg", seconds: seconds(videoId) || 8, meta: { from: videoId } });
  });
}

// ======================= Talking actor driven by your voice =======================
// method: "tts" (type a script) | "sts" (your recording re-voiced by an ElevenLabs voice) | "audio" (use the audio as-is)
export function talkingVoice({ actorId, method = "tts", script = "", audioId, voice, ttsModel, model, prompt = "" }) {
  return startJob("talking-voice", { actorId, method, model }, async (ctx) => {
    if (!actorId) throw new Error("Pick an actor image.");
    let audio;
    if (method === "tts") {
      if (!script.trim()) throw new Error("Write what the actor should say.");
      ctx.progress(8, "Recording the voice…");
      const a = await tts({ model: ttsModel, voice, text: script });
      audio = ctx.save(a.buffer, a.mime, { prompt: script, model: ttsModel || getConfig().defaults.tts, source: "voiceover" });
    } else if (method === "sts") {
      if (!audioId) throw new Error("Upload your voice recording.");
      ctx.progress(8, "Changing the voice…");
      const a = await elevenlabs.speechToSpeech({ audio: readMedia(audioId), voice: voice || getConfig().defaults.voice });
      audio = ctx.save(a.buffer, a.mime, { prompt: "Voice changed", model: "elevenlabs:speech-to-speech", source: "voiceover" });
    } else {
      if (!audioId) throw new Error("Upload the audio the actor should speak.");
      audio = getMedia(audioId);
    }
    ctx.progress(25, "Animating the actor…");
    const lipModel = model || getConfig().defaults.lipsync;
    const v = await lipsync({ model: lipModel, image: readMedia(actorId), audio: readMedia(audio.id), prompt: prompt || "A person talking naturally and expressively to the camera, real gestures and micro-expressions", onProgress: (p, m) => ctx.progress(25 + p * 0.75, m) });
    ctx.save(v.buffer, v.mime, { prompt: script || prompt || "Talking actor", model: lipModel, source: "talking-actor", seconds: seconds(audio.id) || 8, meta: { actor: actorId, audio: audio.id } });
  });
}

// ======================= Actor blasts =======================
export const TRAITS = {
  Gender: ["Male", "Female"],
  Age: ["Young (20s)", "Thirties", "Middle-aged", "Senior"],
  Ethnicity: ["White", "Black", "Hispanic", "East Asian", "South Asian", "Middle Eastern", "Mixed"],
  Look: ["Casual", "Sporty", "Professional", "Glam", "Streetwear", "Nerdy", "Outdoorsy"],
  Setting: ["Bathroom", "Bedroom", "Kitchen", "Living room", "Car", "Café", "Gym", "Office", "Desk", "Park", "Beach", "Street", "Podcast studio", "Store aisle", "Yoga studio"],
  Vibe: ["Excited", "Calm", "Funny", "Serious", "Skeptical", "Warm"],
};
export function ugcBlast({ traits = {}, requirements = "", count = 5, aspect = "9:16", model }) {
  return startJob("ugc-blast", { traits, count }, async (ctx) => {
    for (let i = 0; i < count; i++) {
      const parts = Object.entries(TRAITS).map(([k, all]) => {
        const chosen = traits[k]?.length ? traits[k] : null;
        if (!chosen && (k === "Look" || k === "Vibe")) return null;
        return `${k.toLowerCase()}: ${pick(chosen || all)}`;
      });
      const desc = [parts.filter(Boolean).join(", "), requirements].filter(Boolean).join(". ");
      ctx.progress((i / count) * 100, `Casting ${i + 1}/${count}…`);
      const [f] = await genImage({ model, aspect, prompt: `Photorealistic UGC creator portrait: ${desc}. Looking into the phone camera, natural friendly expression, upper body. ${UGC}` });
      ctx.save(f.buffer, f.mime, { prompt: desc, model: model || getConfig().defaults.image, source: "actor" });
    }
  });
}
export const BLAST_SCENES = ["in a cozy bedroom sitting on the bed", "in a bright kitchen at the counter", "in the driver's seat of a parked car", "at a café table by the window", "walking on a city street", "at a gym, post-workout", "at a home office desk", "on a couch in the living room", "in a bathroom mirror selfie", "outdoors in a park, golden hour", "on a beach", "in a grocery store aisle"];
export function sceneBlast({ actorId, scenes = [], count = 5, aspect = "9:16", model, productId }) {
  return startJob("scene-blast", { actorId, count }, async (ctx) => {
    if (!actorId) throw new Error("Pick an actor image.");
    const list = scenes.length ? scenes : [...BLAST_SCENES].sort(() => Math.random() - 0.5).slice(0, count);
    const refs = [readMedia(actorId), ...(productId ? [readMedia(productId)] : [])];
    for (let i = 0; i < list.length; i++) {
      ctx.progress((i / list.length) * 100, `Scene ${i + 1}/${list.length}: ${list[i]}`);
      const prod = productId ? " holding the exact product from the second reference image (label and shape unchanged)" : "";
      const [f] = await genImage({ model: model || getConfig().defaults.edit, aspect, refs, prompt: `The exact same person from the first reference image (identical face, hair and identity), ${list[i]}${prod}, talking to their phone camera. ${UGC}` });
      ctx.save(f.buffer, f.mime, { prompt: `Scene blast - ${list[i]}`, model: model || getConfig().defaults.edit, source: "scene-blast", meta: { actor: actorId } });
    }
  });
}

// ======================= Carousels =======================
const W = 1080;
const H = 1350;
export const CAROUSEL_STYLES = {
  photo: { name: "Photo + caption", bg: null, text: "&H00FFFFFF", font: "Arial Black", body: "Arial", shade: true },
  twotone: { name: "Two-tone poster", bg: ["0xF4D35E", "0x1D3557"], text: ["&H00573D1D", "&H005ED3F4"], font: "Arial Black", body: "Arial" },
  chalk: { name: "Chalkboard", bg: ["0x1F2A24"], text: ["&H003CF0A6"], font: "Segoe Print", body: "Segoe UI" },
  paper: { name: "Paper notes", bg: ["0xF3ECDD"], text: ["&H00181818"], font: "Georgia", body: "Georgia" },
  editorial: { name: "Editorial", bg: ["0xFFFFFF"], text: ["&H00111111"], font: "Georgia", body: "Segoe UI" },
  grid: { name: "Worn yellow board", bg: ["0xE9C46A"], text: ["&H00222222"], font: "Impact", body: "Arial" },
};
const assEsc = (s = "") => String(s).replace(/\\/g, "").replace(/[{}]/g, "").replace(/\n/g, "\\N");
function slideAss({ headline, body, num, total }, st, idx) {
  const color = Array.isArray(st.text) ? st.text[idx % st.text.length] : st.text;
  const outline = st.shade ? "&H00000000" : color;
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Head,${st.font},104,${color},${color},${outline},&H00000000,1,0,0,0,100,100,0,0,1,${st.shade ? 2 : 0},0,7,90,90,90,1
Style: Body,${st.body},44,${color},${color},${outline},&H00000000,0,0,0,0,100,100,0,0,1,${st.shade ? 1 : 0},0,7,90,90,90,1
Style: Num,${st.body},34,${color},${color},${outline},&H00000000,1,0,0,0,100,100,0,0,1,0,0,9,90,90,80,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:05.00,Head,,0,0,0,,{\\pos(90,${st.shade ? 660 : 420})}${assEsc(headline)}\\N{\\fs26} \\N{\\rBody}${assEsc(body)}
Dialogue: 0,0:00:00.00,0:00:05.00,Num,,0,0,0,,${num}/${total}
`;
}
export function renderSlide(slide, st, idx, bgFile) {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "s.ass"), slideAss(slide, st, idx), "utf8");
  const out = path.join(dir, "slide.png");
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`;
  const shade = st.shade ? `,drawbox=y=ih*0.42:w=iw:h=ih*0.58:color=black@0.55:t=fill` : "";
  const input = bgFile ? ["-i", bgFile] : ["-f", "lavfi", "-i", `color=c=${st.bg[idx % st.bg.length]}:s=${W}x${H}`];
  run([...input, "-vf", `${fit}${shade},ass=s.ass`, "-frames:v", "1", "-update", "1", "slide.png"], { cwd: dir });
  const buf = fs.readFileSync(out);
  fs.rmSync(dir, { recursive: true, force: true });
  return buf;
}
export function carousel({ topic, style = "photo", slides = 6, imageModel }) {
  return startJob("carousel", { topic, style, slides }, async (ctx) => {
    const st = CAROUSEL_STYLES[style] || CAROUSEL_STYLES.photo;
    ctx.progress(5, "Writing the slides…");
    const plan = extractJson(
      await llm({
        system: "You write high-saving Instagram/TikTok carousels. Slide 1 is a scroll-stopping hook, middle slides deliver one idea each, the last slide is a CTA. Headlines <= 8 words, body <= 28 words.",
        prompt: `Topic: ${topic || "(use the brand context)"}\n${slides} slides.\nReturn JSON: {"title":"","caption":"post caption with 3 hashtags","slides":[{"headline":"","body":"","image_prompt":"photo idea for the background (only used for photo style)"}]}`,
        json: true,
      }),
    );
    if (!plan?.slides?.length) throw new Error("Couldn't write the carousel - try a clearer topic.");
    const n = plan.slides.length;
    const ids = [];
    for (let i = 0; i < n; i++) {
      const s = plan.slides[i];
      ctx.progress(10 + (i / n) * 88, `Slide ${i + 1}/${n}…`);
      let bg = null;
      let dir;
      if (!st.bg) {
        const [img] = await genImage({ model: imageModel, aspect: "4:5", prompt: `${s.image_prompt || s.headline}. Editorial photo, room for text in the lower half, no text in image.` });
        dir = tmp();
        bg = path.join(dir, "bg.png");
        fs.writeFileSync(bg, img.buffer);
      }
      const png = renderSlide({ headline: s.headline, body: s.body, num: i + 1, total: n }, st, i, bg);
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
      ids.push(ctx.save(png, "image/png", { prompt: `${s.headline} - ${s.body}`.slice(0, 200), model: st.bg ? "local:carousel" : imageModel || getConfig().defaults.image, source: "carousel", free: !!st.bg, meta: { slide: i + 1, of: n, title: plan.title } }).id);
    }
    return { title: plan.title, caption: plan.caption, slides: plan.slides, mediaIds: ids };
  });
}

// ======================= Timeline: auto-edit and edit-by-instruction =======================
const clipInfo = (id) => {
  const m = getMedia(id);
  return m && { mediaId: id, kind: m.kind, seconds: m.kind === "video" || m.kind === "audio" ? Math.round(seconds(id) * 10) / 10 : null, description: (m.prompt || m.source).slice(0, 160) };
};
const EDIT_RULES = `Project JSON fields: name, aspect ("9:16"|"1:1"|"4:5"|"16:9"), clips:[{mediaId, start?, end? (trim seconds, videos), duration? (seconds, images), text? (short on-screen overlay)}], musicId? (an audio mediaId), musicVolume (0-1), autoCaptions (bool), captionStyle ("bold"|"yellow"|"box"|"minimal"), captions:[{start,end,text}].
Only use mediaIds from the provided media list. Keep UGC pacing tight: hook in the first 2 seconds, 1.5-4s per image, trim dead air.`;
export async function autoEdit({ projectId, mediaIds = [], goal = "" }) {
  const db = getDb();
  const p = projectId && db.projects.find((x) => x.id === projectId);
  const pool = [...new Set([...(p?.clips || []).map((c) => c.mediaId), ...(p?.musicId ? [p.musicId] : []), ...mediaIds])].map(clipInfo).filter(Boolean);
  if (!pool.length) throw new Error("Add some clips first.");
  const out = extractJson(
    await llm({
      system: `You are a senior short-form video editor for UGC ads. You assemble rough cuts from the user's media. ${EDIT_RULES}`,
      prompt: `Media available:\n${JSON.stringify(pool, null, 1)}\n\nGoal: ${goal || "a punchy 15-30s UGC ad"}\nReturn the full project JSON (no prose).`,
      json: true,
    }),
  );
  return applyProject(p, out, pool);
}
export async function editByInstruction({ projectId, instruction }) {
  const p = getDb().projects.find((x) => x.id === projectId);
  if (!p) throw new Error("Project not found");
  const pool = [...new Set([...p.clips.map((c) => c.mediaId), ...(p.musicId ? [p.musicId] : []), ...getDb().media.slice(0, 30).map((m) => m.id)])].map(clipInfo).filter(Boolean);
  const out = extractJson(
    await llm({
      system: `You edit a video timeline project by following the user's note. Change only what the note asks. ${EDIT_RULES}`,
      prompt: `Current project:\n${JSON.stringify({ name: p.name, aspect: p.aspect, clips: p.clips, musicId: p.musicId, musicVolume: p.musicVolume, autoCaptions: p.autoCaptions, captionStyle: p.captionStyle, captions: p.captions }, null, 1)}\n\nMedia library (usable):\n${JSON.stringify(pool, null, 1)}\n\nNote: ${instruction}\nReturn the full updated project JSON.`,
      json: true,
    }),
  );
  return applyProject(p, out, pool);
}
function applyProject(p, out, pool) {
  if (!out?.clips) throw new Error("Robin couldn't produce an edit - try rephrasing.");
  const ok = new Set(pool.map((x) => x.mediaId));
  const clean = {
    name: out.name || p?.name || "Robin's cut",
    aspect: ["9:16", "1:1", "4:5", "16:9"].includes(out.aspect) ? out.aspect : p?.aspect || "9:16",
    clips: out.clips.filter((c) => ok.has(c.mediaId) && getMedia(c.mediaId)?.kind !== "audio").map((c) => ({ mediaId: c.mediaId, start: c.start || undefined, end: c.end || undefined, duration: c.duration || undefined, text: c.text || "" })),
    musicId: out.musicId && ok.has(out.musicId) ? out.musicId : p?.musicId || null,
    musicVolume: typeof out.musicVolume === "number" ? out.musicVolume : p?.musicVolume ?? 0.2,
    autoCaptions: out.autoCaptions ?? p?.autoCaptions ?? false,
    captionStyle: out.captionStyle || p?.captionStyle || "bold",
    captions: Array.isArray(out.captions) ? out.captions.filter((c) => c.text) : p?.captions || [],
  };
  const db = getDb();
  if (p) Object.assign(p, clean, { updatedAt: Date.now() });
  else db.projects.unshift({ id: uid("p_"), createdAt: Date.now(), ...clean });
  saveDb();
  return p || db.projects[0];
}

// ======================= Canvas flows (node graph) =======================
// node: {id, type, x, y, data}; edge: {from, to}
export const NODE_TYPES = {
  media: { label: "Media", out: "media" },
  prompt: { label: "Prompt", out: "text" },
  text: { label: "AI text", out: "text" },
  image: { label: "Image generator", out: "media" },
  edit: { label: "Image edit", out: "media" },
  video: { label: "Video generator", out: "media" },
  voice: { label: "Voice", out: "media" },
  lipsync: { label: "Lip-sync", out: "media" },
};
const ROLE_TEXT = {
  ref: "a reference image",
  product: "the PRODUCT - reproduce it exactly: same shape, packaging, label text, logo and colours",
  person: "the PERSON - keep the same face, hair, skin tone and identity",
  style: "a STYLE reference - match its lighting, colour grade, camera feel and mood, but not its content",
  scene: "the SCENE - use this place / background as the setting",
  main: "the image to edit",
};
function topo(nodes, edges) {
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  edges.forEach((e) => indeg.has(e.to) && indeg.set(e.to, indeg.get(e.to) + 1));
  const q = nodes.filter((n) => !indeg.get(n.id));
  const order = [];
  while (q.length) {
    const n = q.shift();
    order.push(n);
    edges.filter((e) => e.from === n.id).forEach((e) => {
      indeg.set(e.to, indeg.get(e.to) - 1);
      if (!indeg.get(e.to)) q.push(nodes.find((x) => x.id === e.to));
    });
  }
  if (order.length !== nodes.length) throw new Error("The flow has a loop - remove a connection that points backwards.");
  return order;
}
// onlyNodeId: run that node, reusing finished results (cached) from the nodes before it; those without one run too.
export function runCanvas({ nodes = [], edges = [], onlyNodeId, cached = {} }) {
  return startJob("canvas", { nodes: nodes.length }, async (ctx) => {
    const order = topo(nodes, edges);
    const res = {};
    ctx.job.result = { nodes: res };
    const targets = onlyNodeId ? new Set([onlyNodeId, ...ancestors(onlyNodeId, edges)]) : null;
    for (let i = 0; i < order.length; i++) {
      const n = order[i];
      if (targets && !targets.has(n.id)) continue;
      const old = cached[n.id];
      const reusable = old?.status === "done" && (old.text || (old.media || []).every((id) => getMedia(id)));
      if (onlyNodeId && n.id !== onlyNodeId && n.type !== "media" && n.type !== "prompt" && reusable) {
        res[n.id] = { status: "done", ...(old.text ? { text: old.text } : {}), ...(old.media ? { media: old.media } : {}) };
        continue;
      }
      const inEdges = edges.filter((e) => e.to === n.id && res[e.from]);
      const ins = inEdges.map((e) => res[e.from]);
      const texts = ins.map((x) => x.text).filter(Boolean);
      const media = ins.flatMap((x) => x.media || []).map(getMedia).filter(Boolean);
      // images keep the role set on their connection (product, person, style, ...)
      const imgRefs = inEdges.flatMap((e) => (res[e.from].media || []).map(getMedia).filter((m) => m?.kind === "image").map((m) => ({ m, role: ROLE_TEXT[e.role] ? e.role : "ref" })));
      if (n.type === "edit") imgRefs.sort((a, b) => (b.role === "main") - (a.role === "main"));
      const imgs = imgRefs.map((x) => x.m);
      const refNote = imgRefs.length > 1 || imgRefs.some((x) => x.role !== "ref") ? `Reference images, in the order given:\n${imgRefs.map((x, k) => `Image ${k + 1}: ${ROLE_TEXT[x.role]}.`).join("\n")}` : "";
      const d = n.data || {};
      const prompt = [d.prompt, ...texts].filter(Boolean).join("\n\n");
      const withRefs = (p) => [p, refNote].filter(Boolean).join("\n\n");
      res[n.id] = { status: "running" };
      ctx.progress(5 + (i / order.length) * 90, `${NODE_TYPES[n.type]?.label || n.type} (${i + 1}/${order.length})`);
      const save = (f, info) => ctx.save(f.buffer, f.mime, { source: "flow", ...info, ...(f.sentPrompt ? { meta: { sentPrompt: f.sentPrompt } } : {}) }).id;
      try {
        switch (n.type) {
          case "media":
            res[n.id] = { media: d.mediaId ? [d.mediaId] : [] };
            break;
          case "prompt":
            res[n.id] = { text: d.prompt || "" };
            break;
          case "text":
            res[n.id] = { text: await llm({ system: "You are a UGC ad copywriter and prompt engineer. Output only what is asked.", prompt: withRefs(prompt || "Write a UGC ad script."), media: imgs.map((m) => readMedia(m.id)), model: d.model || undefined }) };
            break;
          case "image": {
            const files = await genImage({ model: d.model || undefined, prompt: withRefs(prompt || "A UGC photo"), aspect: d.aspect || "9:16", refs: imgs.map((m) => readMedia(m.id)), refRoles: imgRefs.map((x) => x.role), n: Number(d.count) || 1, onProgress: (p, msg) => msg && ctx.progress(5 + (i / order.length) * 90, `${NODE_TYPES[n.type].label}: ${msg}`) });
            res[n.id] = { media: files.map((f) => save(f, { prompt, model: d.model || getConfig().defaults.image })) };
            break;
          }
          case "edit": {
            if (!imgs.length) throw new Error("Connect an image to edit.");
            const [f] = await genImage({ model: d.model || getConfig().defaults.edit, prompt: withRefs(`Edit the first image: ${prompt}. Keep everything else unchanged and photorealistic.`), aspect: d.aspect || "9:16", refs: imgs.map((m) => readMedia(m.id)), refRoles: imgRefs.map((x) => (x.role === "ref" && x === imgRefs[0] ? "main" : x.role)), onProgress: (p, msg) => msg && ctx.progress(5 + (i / order.length) * 90, `${NODE_TYPES[n.type].label}: ${msg}`) });
            res[n.id] = { media: [save(f, { prompt, model: d.model || getConfig().defaults.edit })] };
            break;
          }
          case "video": {
            const f = await genVideo({ model: d.model || undefined, prompt: prompt || "Natural UGC motion", aspect: d.aspect || "9:16", duration: Number(d.duration) || 8, image: imgs[0] ? readMedia(imgs[0].id) : undefined, lastFrame: imgs[1] && d.frames ? readMedia(imgs[1].id) : undefined });
            res[n.id] = { media: [save(f, { prompt, model: d.model || getConfig().defaults.video, seconds: Number(d.duration) || 8 })] };
            break;
          }
          case "voice": {
            const a = await tts({ model: d.model || undefined, voice: d.voice || undefined, text: prompt });
            res[n.id] = { media: [save(a, { prompt, model: d.model || getConfig().defaults.tts })] };
            break;
          }
          case "lipsync": {
            const audio = media.find((m) => m.kind === "audio");
            const face = imgs[0] || media.find((m) => m.kind === "video");
            if (!audio || !face) throw new Error("Connect an actor image (or video) and a voice.");
            const f = await lipsync({ model: d.model || undefined, image: face.kind === "image" ? readMedia(face.id) : undefined, video: face.kind === "video" ? readMedia(face.id) : undefined, audio: readMedia(audio.id), prompt: d.prompt || "talking naturally to camera" });
            res[n.id] = { media: [save(f, { prompt: "Lip-sync", model: d.model || getConfig().defaults.lipsync })] };
            break;
          }
          default:
            throw new Error(`Unknown node ${n.type}`);
        }
        res[n.id].status = "done";
      } catch (e) {
        res[n.id] = { status: "failed", error: e.message };
        throw new Error(`${NODE_TYPES[n.type]?.label || n.type}: ${e.message}`);
      } finally {
        saveDb();
      }
    }
    return { nodes: res };
  });
}
function ancestors(id, edges, seen = new Set()) {
  for (const e of edges.filter((x) => x.to === id)) if (!seen.has(e.from)) seen.add(e.from), ancestors(e.from, edges, seen);
  return seen;
}

export async function buildCanvas({ description }) {
  const out = extractJson(
    await llm({
      system: `You design node-based generation pipelines for UGC ads. Node types: ${Object.entries(NODE_TYPES).map(([k, v]) => `${k} (${v.label})`).join(", ")}.
media = user's input file (data: {label}); prompt = fixed text (data: {prompt}); text = the AI writes text from inputs (data: {prompt: instruction}); image = generate image from connected text + any number of reference images (data: {prompt, aspect, count}); an edge into image/edit/text from an image may carry "role": "product" | "person" | "style" | "scene" | "ref"; edit = edit connected image (data: {prompt}); video = animate connected image with connected/own prompt (data: {prompt, duration}); voice = speak connected text (data: {}); lipsync = connected actor image + voice -> talking video.
Lay nodes out left-to-right: x from 40 in steps of 300, y from 40 in steps of 220.`,
      prompt: `Build a flow for: ${description}\nReturn JSON: {"name":"","nodes":[{"id":"n1","type":"media","x":40,"y":40,"data":{}}],"edges":[{"from":"n1","to":"n2"}]}`,
      json: true,
    }),
  );
  if (!out?.nodes?.length) throw new Error("Couldn't design that flow - describe the steps a bit more.");
  out.nodes = out.nodes.filter((n) => NODE_TYPES[n.type]).map((n, i) => ({ id: String(n.id || `n${i + 1}`), type: n.type, x: Number(n.x) || 40 + i * 300, y: Number(n.y) || 40, data: n.data || {} }));
  const ids = new Set(out.nodes.map((n) => n.id));
  out.edges = (out.edges || []).filter((e) => ids.has(String(e.from)) && ids.has(String(e.to))).map((e) => ({ from: String(e.from), to: String(e.to), ...(ROLE_TEXT[e.role] ? { role: e.role } : {}) }));
  return out;
}

export function saveCanvas(c) {
  const db = getDb();
  db.canvases ||= [];
  const existing = c.id && db.canvases.find((x) => x.id === c.id);
  // results: what each node made last time, so a saved flow opens with its pictures
  const results = Object.fromEntries(Object.entries(c.results || {}).filter(([, r]) => r?.status === "done").map(([k, r]) => [k, { status: "done", ...(r.text ? { text: String(r.text).slice(0, 20000) } : {}), ...(r.media ? { media: r.media.slice(0, 8) } : {}) }]));
  const data = { name: c.name || "Untitled flow", nodes: c.nodes || [], edges: c.edges || [], results, view: c.view || undefined, updatedAt: Date.now() };
  if (existing) Object.assign(existing, data);
  else db.canvases.unshift({ id: uid("cv_"), createdAt: Date.now(), ...data });
  saveDb();
  return existing || db.canvases[0];
}
