// Scene Builder, Switch Actor, Dubbing, Sound, Enhance, Timeline editor, captions, memories & skills.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { llm, genImage, genVideo, tts, startJob } from "./engine.js";
import { readMedia, getMedia, getConfig, getDb, saveDb, uid, MEDIA_DIR } from "./store.js";
import { extractJson } from "./util.js";
import { splitModel } from "./models.js";
import * as fal from "../providers/fal.js";
import * as openai from "../providers/openai.js";
import * as elevenlabs from "../providers/elevenlabs.js";
import { ffmpegAvailable } from "./features.js";

const UGC = "Authentic UGC look: phone camera, natural light, real skin texture, casual real-life setting, no text overlays, no watermark.";
const ff = () => getConfig().local.ffmpegPath || "ffmpeg";
const mpath = (id) => path.join(MEDIA_DIR, getMedia(id).file);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "robin-"));
function run(args, timeout = 600000) {
  if (!ffmpegAvailable()) throw new Error("This needs ffmpeg. Install it (winget install Gyan.FFmpeg) or set its path in Settings → Local models.");
  const r = spawnSync(ff(), ["-y", "-hide_banner", "-loglevel", "error", ...args], { timeout, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${(r.stderr?.toString() || "").slice(-500)}`);
}
function probeSeconds(file) {
  const probe = ff().replace(/ffmpeg(\.exe)?$/i, "ffprobe$1");
  const r = spawnSync(probe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { timeout: 20000 });
  return Number(r.stdout?.toString().trim()) || 0;
}
const SIZES = { "9:16": [1080, 1920], "16:9": [1920, 1080], "1:1": [1080, 1080], "4:5": [1080, 1350] };

// ======================= Scene Builder =======================
// Claude storyboards the ad, every scene gets a keyframe (with the same actor/product), then each keyframe is animated and stitched.
export async function planScenes({ idea, scenes = 4, seconds = 5, actorId, productId }) {
  const text = await llm({
    system: "You are a UGC ad director. You storyboard short vertical ads shot-by-shot so an AI image model draws each keyframe and an AI video model animates it.",
    prompt: `Storyboard a ${scenes}-scene UGC ad. Idea: ${idea || "(use the brand context)"}
Each scene is ~${seconds}s. ${actorId ? "The same actor (reference image) appears in the scenes." : ""} ${productId ? "The product (reference image) should be clearly shown in at least half the scenes." : ""}
Return JSON: {"title":"","scenes":[{"name":"Hook","image_prompt":"detailed keyframe description: subject, action, setting, camera angle, lighting","motion_prompt":"what moves during the clip + camera movement","line":"what the person says (optional, <= 14 words)","on_screen_text":"optional caption"}]}`,
    json: true,
  });
  const json = extractJson(text);
  if (!json?.scenes) throw new Error("Couldn't plan the scenes - try a clearer idea.");
  return json;
}

export function buildScenes({ scenes, actorId, productId, aspect = "9:16", imageModel, videoModel, duration = 5, animate = true, stitchAll = true, title = "Scene" }) {
  return startJob("scenes", { count: scenes.length, aspect, duration }, async (ctx) => {
    const refs = [productId, actorId].filter(Boolean).map((id) => readMedia(id));
    const keyframes = [];
    const n = scenes.length;
    for (let i = 0; i < n; i++) {
      const s = scenes[i];
      if (s.mediaId) {
        keyframes.push(s.mediaId);
        continue;
      }
      ctx.progress((i / n) * (animate ? 30 : 100), `Keyframe ${i + 1}/${n}: ${s.name || ""}`);
      const who = actorId ? "Keep the person from the actor reference image identical (face, hair, identity)." : "";
      const prod = productId ? "Show the exact product from the first reference image with its label, shape and colors unchanged." : "";
      const [f] = await genImage({ model: imageModel, prompt: `${s.image_prompt}\n${who} ${prod}\n${UGC}`, aspect, refs });
      keyframes.push(ctx.save(f.buffer, f.mime, { prompt: s.image_prompt, model: imageModel || getConfig().defaults.image, source: "scene-keyframe", meta: { scene: i + 1, title } }).id);
    }
    if (!animate) return { keyframes };
    const clips = [];
    for (let i = 0; i < n; i++) {
      const s = scenes[i];
      const base = 30 + (i / n) * 62;
      const say = s.line ? ` The person says: "${s.line}".` : " No dialogue.";
      const v = await genVideo({
        model: videoModel,
        prompt: `${s.motion_prompt || s.image_prompt}.${say} Natural, handheld UGC feel, no subtitles.`,
        aspect,
        duration,
        image: readMedia(keyframes[i]),
        onProgress: (p, m) => ctx.progress(base + (p / 100) * (62 / n), `Scene ${i + 1}/${n}: ${m}`),
      });
      clips.push(ctx.save(v.buffer, v.mime, { prompt: s.motion_prompt || s.image_prompt, model: videoModel || getConfig().defaults.video, source: "scene-clip", seconds: duration, meta: { scene: i + 1, title } }).id);
    }
    if (stitchAll && clips.length > 1) {
      ctx.progress(95, "Stitching scenes…");
      const out = renderTimeline({ aspect, clips: clips.map((id) => ({ mediaId: id })) });
      ctx.save(out, "video/mp4", { prompt: title, model: "ffmpeg", source: "scene-builder", meta: { clips } });
    }
    return { keyframes, clips };
  });
}

// ======================= Switch Actor =======================
// Replace the person in a video with another actor (motion, expressions and timing kept).
export function switchActor({ videoId, actorId, model = "fal:fal-ai/wan/v2.2-14b/animate/replace", prompt = "" }) {
  return startJob("switch-actor", { videoId, actorId, model }, async (ctx) => {
    const { provider, model: endpoint } = splitModel(model);
    if (provider !== "fal") throw new Error("Switch Actor runs on fal.ai models.");
    ctx.progress(5, "Uploading video and actor…");
    const input = { video_url: await fal.fileUrl(readMedia(videoId)), image_url: await fal.fileUrl(readMedia(actorId)) };
    if (prompt) input.prompt = prompt;
    const v = await fal.generic(endpoint, input, "video", ctx.progress, "Switch actor");
    ctx.save(v.buffer, v.mime, { prompt: prompt || "Actor swap", model, source: "switch-actor", seconds: probeSeconds(mpath(videoId)) || 8, meta: { from: videoId, actor: actorId } });
  });
}

// Stills spread over a video (small JPEGs), so a brain that only reads pictures can follow the shots.
export function videoFrames(videoId, most = 8) {
  const file = mpath(videoId);
  const seconds = probeSeconds(file) || 0;
  const count = Math.max(3, Math.min(most, Math.round(seconds / 1.5))); // about one still per 1.5 s
  const dir = tmp();
  try {
    const times = seconds > 0 ? Array.from({ length: count }, (_, i) => +(((i + 0.5) * seconds) / count).toFixed(2)) : [0];
    if (seconds > 0) times[0] = Math.min(0.3, seconds / 10); // the hook: the very first moment
    return {
      seconds,
      frames: times.map((t, i) => {
        const out = path.join(dir, `f${i}.jpg`);
        run(["-ss", String(t), "-i", file, "-frames:v", "1", "-vf", "scale=512:-2", "-q:v", "4", out], 60000);
        return { t, mime: "image/jpeg", base64: fs.readFileSync(out).toString("base64") };
      }),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ======================= Transcribe / captions =======================
export async function transcribe(mediaId) {
  const m = readMedia(mediaId);
  if (m.buffer.length > 24 * 1024 * 1024) {
    // Whisper takes up to 25 MB: send just the audio track.
    const dir = tmp();
    const out = path.join(dir, "a.mp3");
    run(["-i", mpath(mediaId), "-vn", "-ac", "1", "-b:a", "64k", out]);
    const buf = fs.readFileSync(out);
    fs.rmSync(dir, { recursive: true, force: true });
    return openai.transcribe({ media: { mime: "audio/mpeg", base64: buf.toString("base64"), file: "a.mp3" } });
  }
  return openai.transcribe({ media: m });
}

const ts = (t, sep = ",") => {
  const ms = Math.round(t * 1000);
  const h = String(Math.floor(ms / 3600000)).padStart(2, "0");
  const mm = String(Math.floor((ms % 3600000) / 60000)).padStart(2, "0");
  const ss = String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
  return `${h}:${mm}:${ss}${sep}${String(ms % 1000).padStart(3, "0")}`;
};
export const toSrt = (segs) => segs.map((s, i) => `${i + 1}\n${ts(s.start)} --> ${ts(s.end)}\n${s.text}\n`).join("\n");

// Split long segments into short punchy caption chunks (TikTok style, ~3-4 words).
export function chunkCaptions(segments, words = 4) {
  const out = [];
  for (const s of segments) {
    const w = s.text.split(/\s+/).filter(Boolean);
    const per = (s.end - s.start) / Math.max(1, w.length);
    for (let i = 0; i < w.length; i += words) out.push({ start: s.start + i * per, end: s.start + Math.min(w.length, i + words) * per, text: w.slice(i, i + words).join(" ") });
  }
  return out;
}

const STYLES = {
  bold: "FontName=Arial Black,FontSize=13,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=3,Shadow=0,Bold=1,Alignment=2,MarginV=70",
  yellow: "FontName=Arial Black,FontSize=13,PrimaryColour=&H0000E5FF,OutlineColour=&H00000000,BorderStyle=1,Outline=3,Shadow=0,Bold=1,Alignment=2,MarginV=70",
  box: "FontName=Arial,FontSize=11,PrimaryColour=&H00FFFFFF,BackColour=&H99000000,BorderStyle=4,Outline=0,Shadow=0,Bold=1,Alignment=2,MarginV=60",
  top: "FontName=Arial,FontSize=11,PrimaryColour=&H00FFFFFF,BackColour=&H99000000,BorderStyle=4,Outline=0,Shadow=0,Bold=1,Alignment=8,MarginV=90",
  minimal: "FontName=Segoe UI,FontSize=10,PrimaryColour=&H00FFFFFF,OutlineColour=&H66000000,BorderStyle=1,Outline=1,Shadow=1,Alignment=2,MarginV=50",
};

function burn(videoFile, segments, style, outFile, extraVf = "") {
  const dir = path.dirname(outFile);
  const srt = path.join(dir, "subs.srt");
  fs.writeFileSync(srt, toSrt(segments));
  // ffmpeg's subtitles filter wants an escaped path; running inside the folder avoids drive-letter escaping.
  const vf = [extraVf, `subtitles=subs.srt:force_style='${STYLES[style] || STYLES.bold}'`].filter(Boolean).join(",");
  const r = spawnSync(ff(), ["-y", "-hide_banner", "-loglevel", "error", "-i", videoFile, "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "copy", outFile], { cwd: dir, timeout: 900000 });
  if (r.status !== 0) throw new Error(`Caption burn failed: ${(r.stderr?.toString() || "").slice(-400)}`);
}

export function captionVideo({ videoId, style = "bold", words = 4, segments }) {
  return startJob("captions", { videoId, style }, async (ctx) => {
    ctx.progress(10, "Transcribing…");
    const segs = segments || chunkCaptions((await transcribe(videoId)).segments, words);
    ctx.progress(50, "Burning captions…");
    const dir = tmp();
    const out = path.join(dir, "out.mp4");
    burn(mpath(videoId), segs, style, out);
    ctx.save(fs.readFileSync(out), "video/mp4", { prompt: segs.map((s) => s.text).join(" ").slice(0, 200), model: "ffmpeg", source: "captions", meta: { from: videoId } });
    fs.rmSync(dir, { recursive: true, force: true });
    return { segments: segs, srt: toSrt(segs) };
  });
}

// ======================= Dubbing =======================
// Transcribe → translate with Claude (keeping timing) → new voice → lip-sync the video to the new audio.
export function dubVideo({ videoId, language = "Spanish", voice, ttsModel, lipsyncModel = "fal:fal-ai/sync-lipsync/v2", lipsync: doLipsync = true }) {
  return startJob("dub", { videoId, language }, async (ctx) => {
    ctx.progress(5, "Transcribing the original…");
    const t = await transcribe(videoId);
    ctx.progress(25, `Translating to ${language}…`);
    const tr = extractJson(
      await llm({
        system: "You translate spoken UGC ad scripts for dubbing. Keep it natural and casual like a native creator, and keep each line about the same length so it fits the same timing.",
        prompt: `Translate to ${language}. Original transcript (${t.language || "auto"}):\n${t.text}\nReturn JSON: {"script":"full translated spoken script"}`,
        json: true,
      }),
    );
    const script = tr?.script || t.text;
    ctx.progress(40, "Recording the new voice…");
    const audio = await tts({ model: ttsModel, voice, text: script, instructions: `Native ${language} speaker, casual and authentic, like filming a phone video.` });
    const a = ctx.save(audio.buffer, audio.mime, { prompt: script, model: ttsModel || getConfig().defaults.tts, source: "dub-voice" });
    if (!doLipsync) {
      ctx.progress(80, "Replacing the audio track…");
      const dir = tmp();
      const out = path.join(dir, "out.mp4");
      run(["-i", mpath(videoId), "-i", mpath(a.id), "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-shortest", out]);
      ctx.save(fs.readFileSync(out), "video/mp4", { prompt: script, model: "ffmpeg", source: "dub", meta: { from: videoId, language } });
      fs.rmSync(dir, { recursive: true, force: true });
      return { script, original: t.text };
    }
    ctx.progress(50, "Lip-syncing to the new language…");
    const { model: endpoint } = splitModel(lipsyncModel);
    const v = await fal.generic(endpoint, { video_url: await fal.fileUrl(readMedia(videoId)), audio_url: await fal.fileUrl(readMedia(a.id)), sync_mode: "cut_off" }, "video", (p, m) => ctx.progress(50 + p * 0.5, m), "Lip-sync");
    ctx.save(v.buffer, v.mime, { prompt: script, model: lipsyncModel, source: "dub", seconds: probeSeconds(mpath(videoId)) || 8, meta: { from: videoId, language } });
    return { script, original: t.text };
  });
}

// ======================= Sound =======================
export function soundEffect({ prompt, seconds }) {
  return startJob("sfx", { prompt, seconds }, async (ctx) => {
    ctx.progress(20, "Creating sound effect…");
    const a = await elevenlabs.sfx({ text: prompt, seconds });
    ctx.save(a.buffer, a.mime, { prompt, model: "elevenlabs:sound-effects", source: "sfx" });
  });
}
export function music({ prompt, seconds = 30 }) {
  return startJob("music", { prompt, seconds }, async (ctx) => {
    ctx.progress(15, "Composing music…");
    const a = await elevenlabs.music({ prompt, seconds });
    ctx.save(a.buffer, a.mime, { prompt, model: "elevenlabs:music", source: "music" });
  });
}
export function voiceover({ text, voice, model }) {
  return startJob("voiceover", { text }, async (ctx) => {
    ctx.progress(20, "Recording…");
    const a = await tts({ model, voice, text });
    ctx.save(a.buffer, a.mime, { prompt: text, model: model || getConfig().defaults.tts, source: "voiceover" });
  });
}
// AI foley: generate matching sound for a silent video (MMAudio).
export function autoSound({ videoId, prompt = "" }) {
  return startJob("auto-sound", { videoId }, async (ctx) => {
    ctx.progress(5, "Listening to the scene…");
    const v = await fal.generic("fal-ai/mmaudio-v2", { video_url: await fal.fileUrl(readMedia(videoId)), prompt: prompt || "realistic ambient sound matching the scene", num_steps: 25 }, "video", ctx.progress, "Auto sound");
    ctx.save(v.buffer, v.mime, { prompt: prompt || "Auto sound", model: "fal:mmaudio", source: "auto-sound", seconds: probeSeconds(mpath(videoId)) || 8, meta: { from: videoId } });
  });
}
// Mix a music/voice track under a video.
export function mixAudio({ videoId, audioId, volume = 0.25, replace = false }) {
  return startJob("mix", { videoId, audioId }, async (ctx) => {
    ctx.progress(20, "Mixing…");
    const dir = tmp();
    const out = path.join(dir, "out.mp4");
    const hasAudio = spawnSync(ff().replace(/ffmpeg(\.exe)?$/i, "ffprobe$1"), ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", mpath(videoId)]).stdout?.toString().trim();
    if (replace || !hasAudio) run(["-i", mpath(videoId), "-stream_loop", "-1", "-i", mpath(audioId), "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-shortest", out]);
    else run(["-i", mpath(videoId), "-stream_loop", "-1", "-i", mpath(audioId), "-filter_complex", `[1:a]volume=${volume}[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=0[a]`, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", out]);
    ctx.save(fs.readFileSync(out), "video/mp4", { prompt: "Video + soundtrack", model: "ffmpeg", source: "mix", meta: { from: videoId, audio: audioId } });
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

// ======================= Enhance =======================
const ENHANCE = {
  upscale: { endpoint: "fal-ai/clarity-upscaler", kind: "image", input: (url) => ({ image_url: url, upscale_factor: 2 }) },
  "remove-bg": { endpoint: "fal-ai/birefnet", kind: "image", input: (url) => ({ image_url: url }) },
  "video-upscale": { endpoint: "fal-ai/video-upscaler", kind: "video", input: (url) => ({ video_url: url, scale: 2 }) },
};
export function enhance({ mediaId, tool }) {
  const t = ENHANCE[tool];
  if (!t) throw new Error(`Unknown enhance tool ${tool}`);
  return startJob("enhance", { mediaId, tool }, async (ctx) => {
    ctx.progress(5, "Uploading…");
    const f = await fal.generic(t.endpoint, t.input(await fal.fileUrl(readMedia(mediaId))), t.kind, ctx.progress, tool);
    ctx.save(f.buffer, f.mime, { prompt: `${tool} of ${getMedia(mediaId)?.prompt || mediaId}`.slice(0, 160), model: `fal:${t.endpoint}`, source: tool, meta: { from: mediaId } });
  });
}

// ======================= Timeline editor =======================
// clip: {mediaId, start?, end? (trim, seconds), duration? (for images), text?: overlay text}
export function renderTimeline({ aspect = "9:16", clips, musicId, musicVolume = 0.2, captions, captionStyle = "bold" }) {
  if (!clips?.length) throw new Error("Add at least one clip to the timeline.");
  const [W, H] = SIZES[aspect] || SIZES["9:16"];
  const dir = tmp();
  const parts = [];
  clips.forEach((c, i) => {
    const m = getMedia(c.mediaId);
    if (!m) throw new Error(`Clip ${i + 1}: media missing`);
    const out = path.join(dir, `p${i}.mp4`);
    const fit = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=30,format=yuv420p`;
    if (m.kind === "image") {
      const d = Number(c.duration) || 3;
      // Gentle Ken Burns zoom so stills feel like video.
      run(["-loop", "1", "-t", String(d), "-i", mpath(c.mediaId), "-f", "lavfi", "-t", String(d), "-i", "anullsrc=r=44100:cl=stereo", "-vf", `${fit},zoompan=z='min(zoom+0.0008,1.08)':d=${Math.round(d * 30)}:s=${W}x${H}:fps=30`, "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-shortest", out]);
    } else if (m.kind === "video") {
      const trim = [];
      if (c.start) trim.push("-ss", String(c.start));
      if (c.end) trim.push("-to", String(c.end));
      const hasAudio = spawnSync(ff().replace(/ffmpeg(\.exe)?$/i, "ffprobe$1"), ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", mpath(c.mediaId)]).stdout?.toString().trim();
      if (hasAudio) run([...trim, "-i", mpath(c.mediaId), "-vf", fit, "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-ar", "44100", "-ac", "2", out]);
      else run([...trim, "-i", mpath(c.mediaId), "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-vf", fit, "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-shortest", out]);
    } else return; // audio clips go in the music lane
    if (c.text) {
      const withText = path.join(dir, `t${i}.mp4`);
      burn(out, [{ start: 0, end: 600, text: c.text }], "top", withText);
      fs.renameSync(withText, out);
    }
    parts.push(out);
  });
  const list = path.join(dir, "list.txt");
  fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, "/")}'`).join("\n"));
  let cur = path.join(dir, "joined.mp4");
  run(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", cur]);
  if (musicId) {
    const next = path.join(dir, "music.mp4");
    run(["-i", cur, "-stream_loop", "-1", "-i", mpath(musicId), "-filter_complex", `[1:a]volume=${musicVolume}[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=0[a]`, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", next]);
    cur = next;
  }
  if (captions?.length) {
    const next = path.join(dir, "final.mp4");
    burn(cur, captions, captionStyle, next);
    cur = next;
  }
  const buf = fs.readFileSync(cur);
  fs.rmSync(dir, { recursive: true, force: true });
  return buf;
}

export function exportProject(project) {
  return startJob("export", { projectId: project.id, clips: project.clips.length }, async (ctx) => {
    let captions = project.captions;
    if (project.autoCaptions && !captions?.length) {
      ctx.progress(5, "Rendering draft for captions…");
      const draft = renderTimeline({ ...project, captions: null });
      const tmpMedia = ctx.save(draft, "video/mp4", { prompt: `${project.name} (draft)`, model: "ffmpeg", source: "timeline-draft" });
      ctx.progress(35, "Transcribing for captions…");
      captions = chunkCaptions((await transcribe(tmpMedia.id)).segments, project.captionWords || 4);
      const p = getDb().projects.find((x) => x.id === project.id);
      if (p) (p.captions = captions), saveDb();
    }
    ctx.progress(60, "Rendering final video…");
    const out = renderTimeline({ ...project, captions });
    ctx.save(out, "video/mp4", { prompt: project.name, model: "ffmpeg", source: "timeline", meta: { project: project.id } });
    return { captions };
  });
}

export function saveProject(p) {
  const db = getDb();
  const existing = p.id && db.projects.find((x) => x.id === p.id);
  if (existing) Object.assign(existing, p, { updatedAt: Date.now() });
  else db.projects.unshift({ id: uid("p_"), name: "Untitled edit", aspect: "9:16", clips: [], captions: [], createdAt: Date.now(), ...p, id: uid("p_") });
  saveDb();
  return existing || db.projects[0];
}

// ======================= Memories & Skills =======================
export function addMemory(text) {
  const m = { id: uid("mem_"), text: String(text).trim().slice(0, 500), createdAt: Date.now() };
  if (!m.text) throw new Error("Empty memory");
  getDb().memories.unshift(m);
  saveDb();
  return m;
}
export function deleteMemory(id) {
  getDb().memories = getDb().memories.filter((m) => m.id !== id);
  saveDb();
}
export function saveSkill(s) {
  const db = getDb();
  const name = String(s.name || "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
  if (!name || !s.instructions) throw new Error("A skill needs a name and instructions.");
  const existing = s.id && db.skills.find((x) => x.id === s.id);
  const data = { name, description: s.description || "", instructions: s.instructions };
  if (existing) Object.assign(existing, data);
  else db.skills.unshift({ id: uid("sk_"), ...data, createdAt: Date.now() });
  saveDb();
  return existing || db.skills[0];
}
export function deleteSkill(id) {
  getDb().skills = getDb().skills.filter((s) => s.id !== id);
  saveDb();
}
export const STARTER_SKILLS = [
  { name: "tiktok-ad-pack", description: "3 hooks + script + 3 product shots + 1 talking video", instructions: "When asked for a TikTok ad pack: write 3 hooks and pick the strongest, write a 20-30s script with [emotion] tags, generate 3 product-in-hand shots with the product image, then start a talking_actor video with the best actor. Summarize everything at the end with media ids." },
  { name: "review-to-ad", description: "Turn customer review language into ads", instructions: "When given reviews or a product: use web search to read real reviews, pull the 5 most emotional customer phrases, then write 3 UGC scripts that use those exact phrases as hooks." },
  { name: "competitor-remix", description: "Find a competitor's top angle and remake it for us", instructions: "Search the web for the competitor's current ads and landing pages, identify their top 3 angles, then write better versions for our brand and generate one hero image for the best angle." },
];
