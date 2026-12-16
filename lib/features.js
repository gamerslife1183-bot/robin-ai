// Robin.ai UGC tools, built on the engine.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { llm, vision, genImage, genVideo, tts, lipsync, startJob } from "./engine.js";
import { readMedia, getMedia, getConfig, MEDIA_DIR } from "./store.js";
import { extractJson } from "./util.js";

// Look only: never adds a subject, so a short prompt like "banana" stays a banana.
const UGC_STYLE =
  "Style only: candid real-life photo with a natural, slightly imperfect handheld look, natural light, casual everyday setting, realistic colors and textures, no studio lighting, no watermark, no text. Show only the subject described - do not add people, hands or phones unless the prompt asks for them.";
// For prompts that are about a person (actors, product-in-hand shots).
const UGC_PEOPLE_STYLE =
  "Authentic user-generated-content look: selfie-style framing as if taken with a phone front camera (the phone itself not visible), natural window light, real skin texture, slight handheld framing, casual real-life setting, no studio lighting, no watermark, no text overlays.";

const mediaRefs = (ids = []) => ids.filter(Boolean).map((id) => readMedia(id));
const stripTags = (s) => s.replace(/\[[^\]]+\]/g, "").replace(/\s+/g, " ").trim();

// ---------------- Script Lab ----------------
export async function writeScripts({ product, format = "testimonial", platform = "TikTok", seconds = 30, count = 3, language = "English", audience, notes, mediaIds = [] }) {
  const system = `You are Robin, a senior direct-response UGC creative strategist who has written thousands of winning TikTok, Reels and Meta ads.
You write scripts that sound like a real person talking to their phone - never like an ad. Short sentences, contractions, filler where natural.
Start every script with a scroll-stopping hook in the first 2 seconds. Add delivery/emotion tags in square brackets inline, e.g. [excited], [whispers], [laughs], [deadpan], [pause].
Keep claims honest and compliant (no medical promises, no fake guarantees).`;
  const prompt = `Write ${count} distinct UGC video ad scripts.
Product: ${product || "(use the brand context)"}
Format: ${format}
Platform: ${platform}
Target length: ~${seconds} seconds spoken (~${Math.round(seconds * 2.4)} words)
Language: ${language}
${audience ? `Audience: ${audience}` : ""}
${notes ? `Extra direction: ${notes}` : ""}

Return JSON: {"scripts":[{"title":"short angle name","angle":"the persuasion angle","hook":"first line","script":"full spoken script with [emotion] tags","cta":"closing call to action","actor":"who should deliver it (age, look, vibe)","setting":"where it's filmed","broll":["shot idea", "..."],"caption":"post caption with 2-3 hashtags"}]}`;
  const text = await llm({ system, prompt, media: mediaRefs(mediaIds), json: true });
  const json = extractJson(text);
  if (!json?.scripts) return { scripts: [{ title: "Script", script: text }] };
  return json;
}

export async function writeHooks({ product, count = 10, notes }) {
  const text = await llm({
    system: "You are a UGC hook specialist. Hooks are the first 1-2 seconds of a short-form video. Mix curiosity, pattern-interrupt, callout, contrarian, POV and story hooks.",
    prompt: `Write ${count} scroll-stopping hooks for: ${product || "(use brand context)"}. ${notes || ""}
Return JSON: {"hooks":[{"hook":"...","type":"curiosity|callout|contrarian|pov|story|problem|social-proof","visual":"what's on screen in the first second"}]}`,
    json: true,
  });
  return extractJson(text) || { hooks: [{ hook: text }] };
}

// Local models like to wrap the answer: "Here's a rewritten prompt:", "**Prompt:**", quotes, a closing note.
// Keep only the prompt itself.
const PROMPT_LABEL = /^\s*\**\s*(rewritten |enhanced |improved |revised |final |image |video )?(generation )?prompt\s*\**\s*:\s*\**\s*/i;
const INTRO_LINE = /^(here('s| is| are)|sure|certainly|of course|okay|ok|absolutely|below is|this is|i('ve| have)|rewritten|enhanced|improved|revised|final|new|the)\b.*:\s*\**\s*$/i;
const FENCE = /^(`{3}|-{3})/;
export function cleanPrompt(s = "") {
  let lines = String(s).replace(/\r/g, "").split("\n").map((l) => l.trim());
  while (lines.length && (!lines[0] || INTRO_LINE.test(lines[0]) || FENCE.test(lines[0]) || /^\**\s*prompt\s*\**\s*:?\s*\**$/i.test(lines[0]))) lines.shift();
  // Drop a closing note after a blank line ("This prompt captures…", "Note: …", "Let me know…").
  const gap = lines.indexOf("");
  if (gap > 0 && /^(this|note|notes|i |i'|let me|feel free|hope|the prompt|these)/i.test(lines.slice(gap + 1).find(Boolean) || "")) lines = lines.slice(0, gap);
  let out = lines.filter((l) => !FENCE.test(l)).join("\n").trim();
  out = out.replace(PROMPT_LABEL, "").replace(/\*\*(.+?)\*\*/g, "$1").trim();
  if (/^["“'][\s\S]*["”']$/.test(out)) out = out.slice(1, -1).trim();
  return out || String(s).trim();
}

// Turn a rough idea into a detailed generation prompt.
export async function enhancePrompt({ prompt, kind = "image", ugc = true }) {
  const text = await llm({
    system: `You rewrite rough ideas into one excellent ${kind}-generation prompt. First fix obvious typos, and keep exactly the subject, product and action the user describes (a snack or protein "bar" is food, not a pub). Be concrete about subject, action, setting, camera, lens, lighting and mood.${
      kind === "video" ? " Describe motion and camera movement over time, and any spoken dialogue in quotes." : ""
    }${ugc ? ` Default to this look unless told otherwise: ${UGC_STYLE}` : ""} Reply with the prompt only.`,
    prompt,
    maxTokens: 400,
  });
  return { prompt: cleanPrompt(text) };
}

// ---------------- Studio ----------------
export function studioImage({ model, prompt, aspect, refIds = [], n = 1, ugc = false, source = "studio" }) {
  return startJob("image", { model, prompt, aspect, refIds, n }, async (ctx) => {
    const full = ugc ? `Subject: ${prompt}\n\n${UGC_STYLE}` : prompt;
    const files = await genImage({ model, prompt: full, aspect, refs: mediaRefs(refIds), n, onProgress: ctx.progress });
    files.forEach((f) => ctx.save(f.buffer, f.mime, { prompt, model: model || getConfig().defaults.image, source, ...(f.sentPrompt ? { meta: { sentPrompt: f.sentPrompt } } : {}) }));
  });
}

export function studioVideo({ model, prompt, aspect, duration, imageId, lastFrameId, source = "studio" }) {
  return startJob("video", { model, prompt, aspect, duration, imageId, lastFrameId }, async (ctx) => {
    const image = imageId ? readMedia(imageId) : undefined;
    const lastFrame = lastFrameId ? readMedia(lastFrameId) : undefined;
    const f = await genVideo({ model, prompt, aspect, duration, image, lastFrame, onProgress: ctx.progress });
    ctx.save(f.buffer, f.mime, { prompt, model: model || getConfig().defaults.video, source, meta: { from: imageId } });
  });
}

// ---------------- Actors ----------------
export function createActors({ description, count = 4, aspect = "9:16", model }) {
  return startJob("actor", { description, count }, async (ctx) => {
    const looks = ["selfie at home on the couch", "in a bright kitchen", "in their car, parked, daylight", "in a bedroom with ring-light off, natural light", "outdoors on a city street", "in a bathroom mirror"];
    for (let i = 0; i < count; i++) {
      ctx.progress((i / count) * 100, `Casting actor ${i + 1}/${count}…`);
      const prompt = `Photorealistic portrait of a real-looking person for a UGC ad: ${description}. Looking straight into the phone camera, friendly relaxed expression, upper body visible, ${looks[i % looks.length]}. ${UGC_PEOPLE_STYLE}`;
      const [f] = await genImage({ model, prompt, aspect, n: 1 });
      ctx.save(f.buffer, f.mime, { prompt: description, model: model || getConfig().defaults.image, source: "actor" });
    }
  });
}

// ---------------- Product in Hand ----------------
export const PIH_SCENES = {
  holding: "holding the product up next to their face, showing it to the camera, excited expression",
  using: "actively using the product the way it's meant to be used, mid-action",
  unboxing: "unboxing the product at a table, packaging visible, surprised happy reaction",
  closeup: "close-up of their hand holding the product, label clearly readable, face slightly out of focus behind",
  mirror: "mirror selfie holding the product, casual outfit",
  pointing: "pointing at the product with the other hand while talking to camera",
};

export function productInHand({ productId, actorId, actorDescription, scenes = ["holding", "using", "closeup"], aspect = "9:16", model, extra = "" }) {
  return startJob("product-in-hand", { productId, actorId, scenes }, async (ctx) => {
    const refs = mediaRefs([productId, actorId]);
    const who = actorId ? "the exact same person from the second reference image (keep their face, hair and identity identical)" : actorDescription || "a relatable everyday person in their late 20s";
    for (let i = 0; i < scenes.length; i++) {
      const scene = PIH_SCENES[scenes[i]] || scenes[i];
      ctx.progress((i / scenes.length) * 100, `Shot ${i + 1}/${scenes.length}: ${scenes[i]}`);
      const prompt = `Create a photorealistic UGC-style photo of ${who} ${scene}. The product is the exact item from the first reference image - keep its shape, colors, label, logo and text identical and correctly scaled in the hand, with realistic grip, shadows and reflections. ${extra} ${UGC_PEOPLE_STYLE}`;
      const [f] = await genImage({ model: model || getConfig().defaults.edit, prompt, aspect, refs });
      ctx.save(f.buffer, f.mime, { prompt: `Product in hand - ${scenes[i]}`, model: model || getConfig().defaults.edit, source: "product-in-hand" });
    }
  });
}

// ---------------- Magic Editor ----------------
export function magicEdit({ mediaId, instruction, model, refIds = [], aspect = "9:16" }) {
  return startJob("edit", { mediaId, instruction }, async (ctx) => {
    const refs = mediaRefs([mediaId, ...refIds]);
    const prompt = `Edit the first image: ${instruction}. Keep everything else - the person's identity, the product, composition and photo style - unchanged and photorealistic.`;
    const [f] = await genImage({ model: model || getConfig().defaults.edit, prompt, aspect, refs, onProgress: ctx.progress });
    ctx.save(f.buffer, f.mime, { prompt: instruction, model: model || getConfig().defaults.edit, source: "magic-edit", meta: { from: mediaId } });
  });
}

// ---------------- Lookalike (clone a reference scene with a new, copyright-free person) ----------------
export function lookalike({ mediaId, actorId, productId, changes = "", aspect = "9:16", model }) {
  return startJob("lookalike", { mediaId, actorId, productId }, async (ctx) => {
    ctx.progress(10, "Reading the reference scene…");
    const scene = await vision({
      prompt:
        "Describe this image as a detailed image-generation prompt so it can be recreated with a DIFFERENT person: setting, props, outfit, pose, camera angle, framing, lens, lighting, colors, mood. Do not describe or identify the person's face or identity. Reply with the prompt only.",
      media: [readMedia(mediaId)],
    });
    ctx.progress(45, "Recreating with a new person…");
    const who = actorId ? "Use the person from the first reference image as the subject (keep their identity exactly)." : "Use a completely new, different, original person.";
    const prod = productId ? `They hold or use the exact product from the ${actorId ? "second" : "first"} reference image - keep its label, shape and colors identical.` : "";
    const [f] = await genImage({ model: model || (productId || actorId ? getConfig().defaults.edit : undefined), prompt: `${scene}\n\n${who} ${prod} ${changes}\nPhotorealistic.`, aspect, refs: mediaRefs([actorId, productId]) });
    ctx.save(f.buffer, f.mime, { prompt: scene, model: model || getConfig().defaults.image, source: "lookalike", meta: { from: mediaId } });
    return { scene };
  });
}

// ---------------- CopyLab (analyze a winning ad, then remake it) ----------------
export async function analyzeAd({ mediaId, youtube }) {
  const media = mediaId ? [readMedia(mediaId)] : [];
  const text = await vision({
    youtube,
    media,
    json: true,
    prompt: `You are a performance-creative analyst. Break down this ad / short-form video.
Return JSON: {"summary":"one paragraph","hook":{"text":"what's said/shown in the first 3s","why":"why it stops the scroll"},"transcript":[{"t":"0:00","speaker":"","text":""}],"scenes":[{"t":"0:00-0:03","shot":"camera/framing","visual":"what we see","audio":"what's said/heard","purpose":"hook|problem|demo|proof|cta"}],"structure":"e.g. Hook > Problem > Demo > Proof > CTA","emotions":["..."],"cta":"","whyItWorks":["..."],"improvements":["..."]}`,
  });
  return extractJson(text) || { summary: text };
}

export async function remakeAd({ analysis, product, notes, count = 2 }) {
  const text = await llm({
    system: "You are Robin, a UGC creative strategist. You remake proven ad structures for a new product without copying wording - same psychology, fresh script.",
    prompt: `Here is the breakdown of a winning ad:\n${JSON.stringify(analysis).slice(0, 12000)}\n\nRemake it for: ${product || "(the active brand)"}. ${notes || ""}
Write ${count} versions. Return JSON: {"scripts":[{"title":"","hook":"","script":"spoken script with [emotion] tags","cta":"","scenes":[{"shot":"","imagePrompt":"a detailed photoreal UGC image prompt for this scene","motion":"what moves in the video"}]}]}`,
    json: true,
  });
  return extractJson(text) || { scripts: [{ title: "Remake", script: text }] };
}

// ---------------- Talking Actor ----------------
function splitScript(script, maxWords = 19) {
  const sentences = script.match(/[^.!?]+[.!?]*/g) || [script];
  const chunks = [];
  let cur = "";
  for (const s of sentences) {
    const next = (cur + " " + s).trim();
    if (stripTags(next).split(" ").length > maxWords && cur) {
      chunks.push(cur.trim());
      cur = s;
    } else cur = next;
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

const toneFrom = (line) => (line.match(/\[([^\]]+)\]/g) || []).map((t) => t.slice(1, -1)).join(", ") || "natural, warm, conversational";

export function ffmpegAvailable() {
  try {
    return spawnSync(getConfig().local.ffmpegPath || "ffmpeg", ["-version"], { timeout: 4000 }).status === 0;
  } catch {
    return false;
  }
}

export function stitch(mediaIds) {
  const ff = getConfig().local.ffmpegPath || "ffmpeg";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "robin-"));
  const list = path.join(dir, "list.txt");
  fs.writeFileSync(list, mediaIds.map((id) => `file '${path.join(MEDIA_DIR, getMedia(id).file).replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"));
  const out = path.join(dir, "out.mp4");
  let r = spawnSync(ff, ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", out], { timeout: 180000 });
  if (r.status !== 0) r = spawnSync(ff, ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", out], { timeout: 600000 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr?.toString().slice(-400)}`);
  const buf = fs.readFileSync(out);
  fs.rmSync(dir, { recursive: true, force: true });
  return buf;
}

export function talkingActor({ actorId, script, mode = "native", videoModel, ttsModel, voice, setting = "", aspect = "9:16", language = "English" }) {
  return startJob("talking-actor", { actorId, mode, script }, async (ctx) => {
    const actor = actorId ? readMedia(actorId) : undefined;
    if (mode === "lipsync") {
      if (!actor) throw new Error("Lip-sync mode needs an actor image.");
      ctx.progress(10, "Recording the voiceover…");
      const keepTags = (ttsModel || getConfig().defaults.tts).includes("eleven_v3");
      const audio = await tts({ model: ttsModel, voice, text: keepTags ? script : stripTags(script), instructions: `Speak like a real person filming a casual ${language} UGC video on their phone. Delivery: ${toneFrom(script)}.` });
      const a = ctx.save(audio.buffer, audio.mime, { prompt: stripTags(script), model: ttsModel || getConfig().defaults.tts, source: "voiceover" });
      ctx.progress(30, "Animating the actor with lip sync…");
      const v = await lipsync({ image: actor, audio: readMedia(a.id), prompt: `Person talking naturally to the camera ${setting}`, onProgress: (p, m) => ctx.progress(30 + p * 0.7, m) });
      ctx.save(v.buffer, v.mime, { prompt: stripTags(script), model: getConfig().defaults.lipsync, source: "talking-actor" });
      return;
    }

    // Native mode: a video model with built-in speech (Veo 3 / Sora 2) speaks each line.
    const lines = splitScript(script);
    const clips = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const base = (i / lines.length) * 90;
      ctx.progress(base, `Clip ${i + 1}/${lines.length}…`);
      const prompt = `Vertical selfie-style UGC video filmed on a phone front camera. ${actor ? "The person from the reference image" : "A relatable everyday person"}${setting ? `, ${setting},` : ""} talks directly to the camera with natural hand gestures, blinking and real micro-expressions. Speaking ${language} in a ${toneFrom(line)} tone, they say: "${stripTags(line)}". Natural room sound, clear voice, no background music, no subtitles, no on-screen text.`;
      const v = await genVideo({ model: videoModel, prompt, aspect, duration: 8, image: actor, onProgress: (p, m) => ctx.progress(base + (p / 100) * (90 / lines.length), `Clip ${i + 1}/${lines.length}: ${m}`) });
      clips.push(ctx.save(v.buffer, v.mime, { prompt: stripTags(line), model: videoModel || getConfig().defaults.video, source: "talking-actor-clip", meta: { part: i + 1, of: lines.length } }).id);
    }
    if (clips.length > 1 && ffmpegAvailable()) {
      ctx.progress(95, "Stitching clips together…");
      ctx.save(stitch(clips), "video/mp4", { prompt: stripTags(script), model: "ffmpeg", source: "talking-actor", meta: { clips } });
    }
    return { clips };
  });
}

// ---------------- Flows (multi-step pipelines) ----------------
// step: {type:'text'|'image'|'edit'|'video'|'tts'|'lipsync', prompt, model, aspect, duration, useInput:boolean}
export const FLOW_TEMPLATES = [
  {
    id: "product-ugc",
    name: "Product photo → UGC ad clip",
    description: "Upload a product shot. Claude writes the scene, Nano Banana puts it in a creator's hand, Veo animates it with voice.",
    inputs: ["image", "text"],
    steps: [
      { type: "text", prompt: "Product: {{input_text}}. Write ONE vivid sentence describing a UGC creator scene showing this product, then on a new line one punchy 12-word spoken line they say to camera. Format:\nSCENE: ...\nLINE: ..." },
      { type: "image", prompt: "Photorealistic UGC photo: {{step1}}. The product is exactly the item in the reference image.", useInput: true, aspect: "9:16" },
      { type: "video", prompt: "Selfie UGC video. {{step1}}. The person speaks the LINE to camera naturally. No subtitles, no music.", aspect: "9:16", duration: 8 },
    ],
  },
  {
    id: "actor-4-angles",
    name: "Actor → 4 ad-ready angles",
    description: "Generate an actor, then 3 more shots of the same person in different scenes.",
    inputs: ["text"],
    steps: [
      { type: "image", prompt: "Photoreal UGC portrait of {{input_text}}, looking at phone camera, at home, natural light.", aspect: "9:16" },
      { type: "edit", prompt: "Same person, now in a bright kitchen holding a coffee mug, smiling" },
      { type: "edit", prompt: "Same person, now sitting in a parked car talking to the phone camera" },
      { type: "edit", prompt: "Same person, now outdoors walking on a sunny street, selfie angle" },
    ],
  },
  {
    id: "script-voice-avatar",
    name: "Script → voice → talking avatar",
    description: "Claude writes a 20s script, TTS records it, a lip-sync model animates your actor image.",
    inputs: ["image", "text"],
    steps: [
      { type: "text", prompt: "Write a 20-second first-person UGC testimonial script (spoken words only, no tags, no stage directions) for: {{input_text}}" },
      { type: "tts", prompt: "{{step1}}" },
      { type: "lipsync", prompt: "Person talking to the camera naturally", useInput: true },
    ],
  },
];

function fillVars(s = "", vars) {
  return s.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "");
}

export function runFlow({ steps, inputText = "", inputMediaId, name = "Flow" }) {
  return startJob("flow", { name, steps, inputText, inputMediaId }, async (ctx) => {
    const vars = { input_text: inputText, prev: inputText };
    let lastImage = inputMediaId && getMedia(inputMediaId)?.kind === "image" ? inputMediaId : null;
    let lastVideo = null;
    let lastAudio = null;
    const outputs = [];
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const label = `Step ${i + 1}/${steps.length} (${s.type})`;
      const base = (i / steps.length) * 100;
      const onProgress = (p, m) => ctx.progress(base + (p / 100) * (100 / steps.length), `${label}: ${m || ""}`);
      ctx.progress(base, label);
      const prompt = fillVars(s.prompt, vars);
      let out = "";
      if (s.type === "text") {
        out = await llm({ prompt, model: s.model || undefined });
      } else if (s.type === "image") {
        const refs = s.useInput && inputMediaId ? mediaRefs([inputMediaId]) : [];
        const [f] = await genImage({ model: s.model || undefined, prompt, aspect: s.aspect || "9:16", refs, onProgress });
        lastImage = ctx.save(f.buffer, f.mime, { prompt, model: s.model || getConfig().defaults.image, source: "flow" }).id;
        out = lastImage;
      } else if (s.type === "edit") {
        const src = s.useInput && inputMediaId ? inputMediaId : lastImage;
        if (!src) throw new Error(`${label} needs an image from an earlier step.`);
        const [f] = await genImage({ model: s.model || getConfig().defaults.edit, prompt: `${prompt}. Keep the same person/product identity, photorealistic.`, aspect: s.aspect || "9:16", refs: mediaRefs([src]), onProgress });
        lastImage = ctx.save(f.buffer, f.mime, { prompt, model: s.model || getConfig().defaults.edit, source: "flow" }).id;
        out = lastImage;
      } else if (s.type === "video") {
        const img = s.useInput && inputMediaId ? inputMediaId : lastImage;
        const f = await genVideo({ model: s.model || undefined, prompt, aspect: s.aspect || "9:16", duration: s.duration || 8, image: img ? readMedia(img) : undefined, onProgress });
        lastVideo = ctx.save(f.buffer, f.mime, { prompt, model: s.model || getConfig().defaults.video, source: "flow" }).id;
        out = lastVideo;
      } else if (s.type === "tts") {
        const a = await tts({ model: s.model || undefined, text: stripTags(prompt) });
        lastAudio = ctx.save(a.buffer, a.mime, { prompt, model: s.model || getConfig().defaults.tts, source: "flow" }).id;
        out = lastAudio;
      } else if (s.type === "lipsync") {
        const img = s.useInput && inputMediaId ? inputMediaId : lastImage;
        if (!lastAudio) throw new Error(`${label} needs a voice (tts) step before it.`);
        const f = await lipsync({ model: s.model || undefined, image: img ? readMedia(img) : undefined, video: !img && lastVideo ? readMedia(lastVideo) : undefined, audio: readMedia(lastAudio), prompt, onProgress });
        lastVideo = ctx.save(f.buffer, f.mime, { prompt, model: s.model || getConfig().defaults.lipsync, source: "flow" }).id;
        out = lastVideo;
      }
      vars[`step${i + 1}`] = out;
      vars.prev = out;
      outputs.push({ step: i + 1, type: s.type, output: out });
    }
    return { outputs };
  });
}
