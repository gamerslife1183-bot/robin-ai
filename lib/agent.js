// "Robin" - the creative agent. Claude plans, writes and calls Robin's generation tools.
import { chat, textOf } from "../providers/anthropic.js";
import { chatLikeClaude } from "../providers/local.js";
import * as local from "../providers/local.js";
import { LOCAL_WEB_TOOLS, webSearch, webFetch } from "./localweb.js";
import { getConfig, getDb, saveDb, uid, readMedia, getMedia } from "./store.js";
import { brandContext, waitJob, useLocalBrain } from "./engine.js";
import { splitModel, MODELS } from "./models.js";
import * as F from "./features.js";
import * as X from "./extras.js";
import * as Y from "./extras2.js";
import { WEB_TOOLS } from "./research.js";

const SYSTEM = `You are Robin, the creative director inside Robin.ai - a studio for UGC (user-generated-content) ads.
You help the user go from idea to finished images and videos: you research angles, write hooks and scripts with [emotion] tags, design shots, and you call tools to actually generate images and videos.

How to work:
- Be concise and practical. Propose, then act. If the user asks for assets, generate them - don't just describe them.
- Write rich, specific generation prompts (subject, action, setting, camera, lighting). For UGC use an authentic phone-camera look unless told otherwise.
- Images finish within the tool call and you get media ids back. Videos take minutes: start them, give the user the job id, and keep going; they appear in the chat and Library when done.
- To keep the same person across shots, pass their image as a reference (reference_media_ids or actor_media_id).
- Media the user attaches are listed as media ids in their message - use them as references. Attached videos come with stills or a shot-by-shot breakdown (and the spoken words when available): use them to break the ad down - never ask the user to upload something that is already listed.
- To remake an ad you need the user's product: if you don't know it (no brand info, no product picture), give the breakdown and plan, then ask for the product name or a product photo instead of inventing one.
- If the user talks about an attachment but no media ids are listed, ask them to click "Attach" under the message box.
- You can search and read the web (web_search, web_fetch) for trends, competitors' ads, reviews and product facts. Cite what you found.
- Use remember for standing preferences. Use build_scenes for multi-shot ads, add_captions for subtitles, dub_video for translations.
- Video models with speech (Veo 3.x, Sora 2) can say a short line (~8s, ~18 words). For longer talking ads use talking_actor.
Available models:
IMAGE: ${MODELS.image.map((m) => m.id).join(", ")}
VIDEO: ${MODELS.video.map((m) => m.id).join(", ")}
Leave model empty to use the user's defaults.`;

// Extra guidance for a smaller local model.
const LOCAL_NOTE = `\n\nTool use: call a tool by name with JSON arguments that match its schema. Call web_search before stating current facts, then web_fetch a result for detail. Never end a reply by announcing a step ("I'll generate…"): either call the tool now, or stop and ask the user the one thing you need. After the tools return, answer the user in plain words and mention any media ids you created.`;

export const TOOLS = [
  {
    name: "generate_image",
    description: "Generate one or more images. Waits for the result and returns media ids and URLs.",
    input_schema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Detailed image prompt" },
        aspect_ratio: { type: "string", enum: ["9:16", "1:1", "4:5", "16:9", "3:4"] },
        count: { type: "integer", minimum: 1, maximum: 4 },
        reference_media_ids: { type: "array", items: { type: "string" }, description: "Images to use as references (product, actor, style)" },
        model: { type: "string", description: "provider:model id, optional" },
      },
      required: ["prompt"],
    },
  },
  {
    name: "edit_image",
    description: "Edit an existing image with an instruction (swap background, relight, change outfit, add product, etc.). Returns the new media id.",
    input_schema: {
      type: "object",
      properties: {
        media_id: { type: "string" },
        instruction: { type: "string" },
        reference_media_ids: { type: "array", items: { type: "string" } },
        model: { type: "string" },
      },
      required: ["media_id", "instruction"],
    },
  },
  {
    name: "generate_video",
    description: "Start a video generation (text-to-video, or image-to-video when image_media_id is given). Returns a job id immediately.",
    input_schema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Describe the scene, motion, camera, and any spoken line in quotes" },
        image_media_id: { type: "string", description: "Starting frame / actor image" },
        aspect_ratio: { type: "string", enum: ["9:16", "16:9", "1:1"] },
        duration_seconds: { type: "integer" },
        model: { type: "string" },
      },
      required: ["prompt"],
    },
  },
  {
    name: "product_in_hand",
    description: "Generate UGC photos of a person holding/using the product. Waits and returns media ids.",
    input_schema: {
      type: "object",
      properties: {
        product_media_id: { type: "string" },
        actor_media_id: { type: "string", description: "Optional person to keep consistent" },
        actor_description: { type: "string" },
        scenes: { type: "array", items: { type: "string" }, description: `Any of ${Object.keys(F.PIH_SCENES).join(", ")}, or free text` },
      },
      required: ["product_media_id"],
    },
  },
  {
    name: "talking_actor",
    description: "Start a talking-head UGC video: the actor speaks the script. mode 'native' = Veo/Sora speak each ~8s line (stitched if ffmpeg exists); 'lipsync' = TTS voice + lip-sync model. Returns a job id.",
    input_schema: {
      type: "object",
      properties: {
        actor_media_id: { type: "string" },
        script: { type: "string", description: "Spoken script; [emotion] tags allowed" },
        mode: { type: "string", enum: ["native", "lipsync"] },
        setting: { type: "string", description: "Where they are, e.g. 'sitting in their car'" },
      },
      required: ["script"],
    },
  },
  {
    name: "list_library",
    description: "List recent media in the user's library (ids, kinds, prompts).",
    input_schema: { type: "object", properties: { kind: { type: "string", enum: ["image", "video", "audio", "any"] }, limit: { type: "integer" } } },
  },
  {
    name: "list_actors",
    description: "List the user's saved AI actors with their media ids.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "remember",
    description: "Save a lasting fact or preference the user wants Robin to always remember (brand rules, favorite actor, tone). Use when the user says 'remember…' or states a standing preference.",
    input_schema: { type: "object", properties: { fact: { type: "string" } }, required: ["fact"] },
  },
  {
    name: "build_scenes",
    description: "Storyboard and produce a multi-scene ad: plans scenes, draws a keyframe for each (same actor/product), animates each and stitches them. Returns a job id.",
    input_schema: {
      type: "object",
      properties: { idea: { type: "string" }, scenes: { type: "integer", minimum: 2, maximum: 8 }, actor_media_id: { type: "string" }, product_media_id: { type: "string" }, animate: { type: "boolean" } },
      required: ["idea"],
    },
  },
  {
    name: "make_carousel",
    description: "Write and render an Instagram/TikTok carousel (1080x1350 slides + caption). Styles: photo, twotone, chalk, paper, editorial, grid. Returns a job id.",
    input_schema: { type: "object", properties: { topic: { type: "string" }, style: { type: "string", enum: ["photo", "twotone", "chalk", "paper", "editorial", "grid"] }, slides: { type: "integer", minimum: 3, maximum: 10 } }, required: ["topic"] },
  },
  {
    name: "cast_actor_batch",
    description: "Generate several different UGC creator portraits at once from traits (e.g. {Gender:['Female'], Age:['Young (20s)'], Setting:['Kitchen']}) plus free-text requirements. Returns a job id.",
    input_schema: { type: "object", properties: { traits: { type: "object" }, requirements: { type: "string" }, count: { type: "integer", minimum: 1, maximum: 10 } } },
  },
  {
    name: "actor_scene_batch",
    description: "Put one actor (image media id) into several different scenes/locations, optionally holding a product. Returns a job id.",
    input_schema: { type: "object", properties: { actor_media_id: { type: "string" }, product_media_id: { type: "string" }, scenes: { type: "array", items: { type: "string" } }, count: { type: "integer", minimum: 1, maximum: 10 } }, required: ["actor_media_id"] },
  },
  {
    name: "extend_video",
    description: "Make a video longer: continues from its last frame with a new shot and joins them. Returns a job id.",
    input_schema: { type: "object", properties: { video_media_id: { type: "string" }, prompt: { type: "string" }, seconds: { type: "integer" } }, required: ["video_media_id"] },
  },
  {
    name: "add_captions",
    description: "Burn TikTok-style captions into a video (auto-transcribed). Returns a job id.",
    input_schema: { type: "object", properties: { video_media_id: { type: "string" }, style: { type: "string", enum: ["bold", "yellow", "box", "minimal"] } }, required: ["video_media_id"] },
  },
  {
    name: "dub_video",
    description: "Translate a talking video into another language with a new voice and lip sync. Returns a job id.",
    input_schema: { type: "object", properties: { video_media_id: { type: "string" }, language: { type: "string" } }, required: ["video_media_id", "language"] },
  },
  {
    name: "check_job",
    description: "Check the status of a generation job.",
    input_schema: { type: "object", properties: { job_id: { type: "string" } }, required: ["job_id"] },
  },
];

const brief = (m) => ({ media_id: m.id, kind: m.kind, url: m.url, prompt: (m.prompt || "").slice(0, 120) });

async function finish(job, ms = 180000) {
  await Promise.race([waitJob(job.id), new Promise((r) => setTimeout(r, ms))]);
  if (job.status === "done") return { status: "done", job_id: job.id, media: job.outputs.map((id) => brief(getMedia(id))) };
  if (job.status === "failed") return { status: "failed", job_id: job.id, error: job.error };
  return { status: "still running", job_id: job.id, note: "It will appear in the chat/Library when done." };
}

// Tools that take pictures get pictures: a video or a made-up id goes back to the brain as a clear error.
function picture(id, what, optional = true) {
  if (!id) {
    if (optional) return undefined;
    throw new Error(`${what} is missing. Ask the user to attach ${what}.`);
  }
  const m = getMedia(id);
  if (!m) throw new Error(`There is no media with id ${id}. Use only ids listed in the chat, or ask the user to attach ${what}.`);
  if (m.kind !== "image") throw new Error(`${id} is a ${m.kind}, not a picture, so it can't be used as ${what}. Ask the user to attach ${what}.`);
  return id;
}
const pictures = (ids = []) => ids.filter((id) => getMedia(id)?.kind === "image");
// The user's default models unless the brain names one the user has a key for (a small local brain guesses: never let it pick).
function modelOf(id) {
  if (!id || useLocalBrain()) return undefined;
  const p = String(id).split(":")[0];
  const keys = getConfig().keys || {};
  return p === "local" || keys[p] || (p === "google" && keys.vertex) ? id : undefined;
}
// Long jobs answer at once, but a job that fails straight away (no key, no model) is reported as failed, not "started".
async function begun(job, extra = {}) {
  await Promise.race([waitJob(job.id), new Promise((r) => setTimeout(r, 5000))]);
  if (job.status === "failed") return { status: "failed", job_id: job.id, error: job.error, note: "Tell the user plainly that this step failed and why." };
  if (job.status === "done") return { status: "done", job_id: job.id, media: job.outputs.map((id) => brief(getMedia(id))), ...extra };
  return { status: "started", job_id: job.id, ...extra };
}

export async function runTool(name, input, started = []) {
  const track = (job) => (started.push(job.id), job);
  switch (name) {
    // Local brain only (Claude searches by itself)
    case "web_search":
      return { results: await webSearch(input.query, 8) };
    case "web_fetch":
      return await webFetch(input.url, 8000);
    case "generate_image":
      return finish(track(F.studioImage({ model: modelOf(input.model), prompt: input.prompt, aspect: input.aspect_ratio || "9:16", refIds: pictures(input.reference_media_ids), n: input.count || 1, source: "agent" })));
    case "edit_image":
      return finish(track(F.magicEdit({ mediaId: picture(input.media_id, "the picture to edit", false), instruction: input.instruction, model: modelOf(input.model), refIds: pictures(input.reference_media_ids) })));
    case "generate_video": {
      const job = track(F.studioVideo({ model: modelOf(input.model), prompt: input.prompt, aspect: input.aspect_ratio || "9:16", duration: input.duration_seconds || 8, imageId: picture(input.image_media_id, "a starting picture"), source: "agent" }));
      return begun(job);
    }
    case "product_in_hand":
      return finish(track(F.productInHand({ productId: picture(input.product_media_id, "a product photo", false), actorId: picture(input.actor_media_id, "an actor picture"), actorDescription: input.actor_description, scenes: input.scenes?.length ? input.scenes : ["holding", "using", "closeup"] })), 300000);
    case "talking_actor": {
      const job = track(F.talkingActor({ actorId: picture(input.actor_media_id, "an actor picture"), script: input.script, mode: input.mode || "native", setting: input.setting || "" }));
      return begun(job);
    }
    case "list_library": {
      const kind = input.kind && input.kind !== "any" ? input.kind : null;
      return getDb().media.filter((m) => !kind || m.kind === kind).slice(0, input.limit || 20).map(brief);
    }
    case "list_actors":
      return getDb().actors.map((a) => ({ name: a.name, media_id: a.mediaId, description: a.description }));
    case "remember":
      return { saved: X.addMemory(input.fact).text };
    case "build_scenes": {
      const plan = await X.planScenes({ idea: input.idea, scenes: input.scenes || 4, actorId: input.actor_media_id, productId: input.product_media_id });
      const job = track(X.buildScenes({ scenes: plan.scenes, actorId: input.actor_media_id, productId: input.product_media_id, animate: input.animate !== false, title: plan.title }));
      return begun(job, { plan });
    }
    case "make_carousel":
      return begun(track(Y.carousel({ topic: input.topic, style: input.style || "photo", slides: input.slides || 6 })));
    case "cast_actor_batch":
      return begun(track(Y.ugcBlast({ traits: input.traits || {}, requirements: input.requirements || "", count: input.count || 4 })));
    case "actor_scene_batch":
      return begun(track(Y.sceneBlast({ actorId: picture(input.actor_media_id, "an actor picture", false), productId: picture(input.product_media_id, "a product photo"), scenes: input.scenes || [], count: input.count || 4 })));
    case "extend_video":
      return begun(track(Y.extendVideo({ videoId: input.video_media_id, prompt: input.prompt || "", duration: input.seconds || 8 })));
    case "add_captions":
      return begun(track(X.captionVideo({ videoId: input.video_media_id, style: input.style || "bold" })));
    case "dub_video":
      return begun(track(X.dubVideo({ videoId: input.video_media_id, language: input.language })));
    case "check_job": {
      const j = getDb().jobs.find((x) => x.id === input.job_id);
      if (!j) return { error: "no such job" };
      return { status: j.status, progress: j.progress, message: j.message, error: j.error, media: j.outputs.map((id) => brief(getMedia(id))) };
    }
    default:
      return { error: `unknown tool ${name}` };
  }
}

export function getChat(id) {
  return getDb().chats.find((c) => c.id === id);
}

let webOk = true;
const ANNOUNCE_RE = /\b(let'?s|i'?ll|i will|i'm going to|now,? i'?ll|next,? i'?ll)\s+(start|begin|now|go ahead|generat|creat|make|produc|build|render)/i;

const LOOK_SYS = `You describe attached media for a UGC ad director who cannot see them. Be factual and specific. Copy any printed or on-screen words exactly. No preamble.`;
const VIDEO_ASK = (n, seconds) => `These ${n} stills are taken in order from one ${seconds ? `${Math.round(seconds)}-second ` : ""}video ad (the first one is the opening moment). For each still write one line: "Still K (at Ns): shot type and camera, who/what is in it, action, setting, any on-screen text". Then write:
Hook: what grabs attention in the first seconds and why.
Beats: the story structure in 3-6 short steps.
Pacing: how fast the cuts feel and how the shots change.
Product: how and when the product appears.`;

// The local brain can't see: a vision model on this PC looks and reports in words.
async function lookLocally(id, images, what, prompt) {
  const vm = await local.visionModel().catch(() => "");
  if (!vm) return `[Robin couldn't look at ${what} ${id}: no vision model on this PC. Run "ollama pull qwen3-vl:8b-instruct" (about 6 GB) so Robin can see pictures and videos.]`;
  try {
    const said = String(await local.seeText({ model: vm, system: LOOK_SYS, prompt: prompt || "Describe this picture in 3-5 sentences: subject, people (look, age, clothing), product and its printed words, setting, lighting, camera angle.", images, maxTokens: 1500 })).trim();
    return said ? `[What Robin saw in ${what} ${id}]\n${said}` : "";
  } catch (e) {
    return `[Robin couldn't look at ${what} ${id}: ${e.message}]`;
  }
}

async function watchVideo(id, isLocal, content) {
  let v;
  try {
    v = X.videoFrames(id, 8);
  } catch (e) {
    return `[Robin couldn't open video ${id}: ${e.message}]`;
  }
  let words = "";
  if (getConfig().keys?.openai) {
    try {
      words = (await X.transcribe(id)).text || "";
    } catch {}
  }
  const said = words ? `\n[What is said in video ${id}]\n${words.slice(0, 4000)}` : "";
  if (!isLocal) {
    // Claude reads the stills directly.
    content.push({ type: "text", text: `Stills from video ${id}${v.seconds ? ` (${Math.round(v.seconds)} s)` : ""}, in order:` });
    for (const f of v.frames) content.push({ type: "text", text: `at ${f.t}s` }, { type: "image", source: { type: "base64", media_type: f.mime, data: f.base64 } });
    return said.trim();
  }
  return (await lookLocally(id, v.frames, "video", VIDEO_ASK(v.frames.length, v.seconds))) + said;
}

export async function sendMessage({ chatId, text, mediaIds = [] }) {
  const db = getDb();
  let c = chatId && getChat(chatId);
  if (!c) {
    c = { id: uid("c_"), title: text.slice(0, 48) || "New chat", api: [], display: [], createdAt: Date.now() };
    db.chats.unshift(c);
  }

  const content = [];
  const seen = [];
  const local = useLocalBrain();
  for (const id of mediaIds) {
    const m = readMedia(id);
    if (m.kind === "image") {
      if (local) seen.push(await lookLocally(id, [m], "picture"));
      else content.push({ type: "image", source: { type: "base64", media_type: m.mime, data: m.base64 } });
    } else if (m.kind === "video") {
      seen.push(await watchVideo(id, local, content));
    }
  }
  const attachNote = mediaIds.length ? `\n\n[Attached media ids: ${mediaIds.map((id) => `${id} (${getMedia(id)?.kind})`).join(", ")}]` : "";
  const seenNote = seen.filter(Boolean).length ? `\n\n${seen.filter(Boolean).join("\n\n")}` : "";
  content.push({ type: "text", text: (text || "(see attachments)") + attachNote + seenNote });
  c.api.push({ role: "user", content });
  c.display.push({ role: "user", text, media: mediaIds, mediaKinds: mediaIds.map((id) => getMedia(id)?.kind || "image"), at: Date.now() });

  const llmId = getConfig().defaults.llm;
  const model = llmId.startsWith("anthropic:") ? splitModel(llmId).model : "claude-opus-5-5";
  const started = [];
  const toolLog = [];
  let reply = "";
  let nudged = false;

  for (let turn = 0; turn < 12; turn++) {
    const skills = getDb().skills || [];
    const skillText = skills.length ? `\n\n<skills>\nSaved skills (recipes). When the user types /name or the request matches, follow that skill:\n${skills.map((k) => `/${k.name}: ${k.description}\n${k.instructions}`).join("\n\n")}\n</skills>` : "";
    const ask = (web) =>
      useLocalBrain()
        ? chatLikeClaude({ system: SYSTEM + LOCAL_NOTE + skillText + brandContext(), messages: c.api, tools: [...TOOLS, ...LOCAL_WEB_TOOLS] })
        : chat({ model, system: SYSTEM + skillText + brandContext(), messages: c.api, tools: web ? [...TOOLS, ...WEB_TOOLS] : TOOLS, effort: getConfig().defaults.effort, maxTokens: 16000 });
    let res;
    try {
      res = await ask(webOk);
    } catch (e) {
      // Web search may be switched off for the user's Anthropic org: carry on without it.
      if (!webOk || !/web_search|web_fetch|server tool|not enabled/i.test(e.message)) throw e;
      webOk = false;
      res = await ask(false);
    }
    // Keep the whole content (thinking blocks included) so the next request replays it unchanged.
    c.api.push({ role: "assistant", content: res.content });
    if (res.stop_reason === "refusal") {
      reply = "I can't help with that one - try rephrasing the request.";
      break;
    }
    const said = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    if (said) reply += (reply ? "\n\n" : "") + said;
    if (res.stop_reason === "pause_turn") continue;
    // A small local model often ends on "I'll start generating…" without doing it: nudge it once.
    if (res.stop_reason !== "tool_use" && useLocalBrain() && !nudged && ANNOUNCE_RE.test(said.split(/\n/).filter(Boolean).slice(-2).join(" "))) {
      nudged = true;
      c.api.push({ role: "user", content: [{ type: "text", text: "Go ahead now: call the tools for that step - do not repeat the plan. If you need something from me first (for example my product name or a product photo), ask me for it in one short line instead." }] });
      continue;
    }
    if (res.stop_reason !== "tool_use") break;

    const uses = res.content.filter((b) => b.type === "tool_use");
    const results = await Promise.all(
      uses.map(async (u) => {
        try {
          const out = await runTool(u.name, u.input, started);
          toolLog.push({ tool: u.name, input: u.input, ok: true });
          return { type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out) };
        } catch (e) {
          toolLog.push({ tool: u.name, input: u.input, ok: false, error: e.message });
          return { type: "tool_result", tool_use_id: u.id, content: `Error: ${e.message}`, is_error: true };
        }
      }),
    );
    c.api.push({ role: "user", content: results });
  }

  c.display.push({ role: "assistant", text: reply || "(done)", jobs: started, tools: toolLog, at: Date.now() });
  saveDb();
  return { chatId: c.id, reply, jobs: started, tools: toolLog };
}

export { textOf };
