// "Robin" - the creative agent. Claude plans, writes and calls Robin's generation tools.
import { chat, textOf } from "../providers/anthropic.js";
import { chatLikeClaude } from "../providers/local.js";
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
- Media the user attaches are listed as media ids in their message - use them as references.
- You can search and read the web (web_search, web_fetch) for trends, competitors' ads, reviews and product facts. Cite what you found.
- Use remember for standing preferences. Use build_scenes for multi-shot ads, add_captions for subtitles, dub_video for translations.
- Video models with speech (Veo 3.x, Sora 2) can say a short line (~8s, ~18 words). For longer talking ads use talking_actor.
Available models:
IMAGE: ${MODELS.image.map((m) => m.id).join(", ")}
VIDEO: ${MODELS.video.map((m) => m.id).join(", ")}
Leave model empty to use the user's defaults.`;

// Extra guidance for a smaller local model.
const LOCAL_NOTE = `\n\nTool use: call a tool by name with JSON arguments that match its schema. Call web_search before stating current facts, then web_fetch a result for detail. After the tools return, answer the user in plain words and mention any media ids you created.`;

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

export async function runTool(name, input, started = []) {
  const track = (job) => (started.push(job.id), job);
  switch (name) {
    // Local brain only (Claude searches by itself)
    case "web_search":
      return { results: await webSearch(input.query, 8) };
    case "web_fetch":
      return await webFetch(input.url, 8000);
    case "generate_image":
      return finish(track(F.studioImage({ model: input.model, prompt: input.prompt, aspect: input.aspect_ratio || "9:16", refIds: input.reference_media_ids || [], n: input.count || 1, source: "agent" })));
    case "edit_image":
      return finish(track(F.magicEdit({ mediaId: input.media_id, instruction: input.instruction, model: input.model, refIds: input.reference_media_ids || [] })));
    case "generate_video": {
      const job = track(F.studioVideo({ model: input.model, prompt: input.prompt, aspect: input.aspect_ratio || "9:16", duration: input.duration_seconds || 8, imageId: input.image_media_id, source: "agent" }));
      return { status: "started", job_id: job.id };
    }
    case "product_in_hand":
      return finish(track(F.productInHand({ productId: input.product_media_id, actorId: input.actor_media_id, actorDescription: input.actor_description, scenes: input.scenes?.length ? input.scenes : ["holding", "using", "closeup"] })), 300000);
    case "talking_actor": {
      const job = track(F.talkingActor({ actorId: input.actor_media_id, script: input.script, mode: input.mode || "native", setting: input.setting || "" }));
      return { status: "started", job_id: job.id };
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
      return { status: "started", job_id: job.id, plan };
    }
    case "make_carousel":
      return { status: "started", job_id: track(Y.carousel({ topic: input.topic, style: input.style || "photo", slides: input.slides || 6 })).id };
    case "cast_actor_batch":
      return { status: "started", job_id: track(Y.ugcBlast({ traits: input.traits || {}, requirements: input.requirements || "", count: input.count || 4 })).id };
    case "actor_scene_batch":
      return { status: "started", job_id: track(Y.sceneBlast({ actorId: input.actor_media_id, productId: input.product_media_id, scenes: input.scenes || [], count: input.count || 4 })).id };
    case "extend_video":
      return { status: "started", job_id: track(Y.extendVideo({ videoId: input.video_media_id, prompt: input.prompt || "", duration: input.seconds || 8 })).id };
    case "add_captions":
      return { status: "started", job_id: track(X.captionVideo({ videoId: input.video_media_id, style: input.style || "bold" })).id };
    case "dub_video":
      return { status: "started", job_id: track(X.dubVideo({ videoId: input.video_media_id, language: input.language })).id };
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

export async function sendMessage({ chatId, text, mediaIds = [] }) {
  const db = getDb();
  let c = chatId && getChat(chatId);
  if (!c) {
    c = { id: uid("c_"), title: text.slice(0, 48) || "New chat", api: [], display: [], createdAt: Date.now() };
    db.chats.unshift(c);
  }

  const content = [];
  for (const id of mediaIds) {
    const m = readMedia(id);
    if (m.kind === "image") content.push({ type: "image", source: { type: "base64", media_type: m.mime, data: m.base64 } });
  }
  const attachNote = mediaIds.length ? `\n\n[Attached media ids: ${mediaIds.map((id) => `${id} (${getMedia(id)?.kind})`).join(", ")}]` : "";
  content.push({ type: "text", text: (text || "(see attachments)") + attachNote });
  c.api.push({ role: "user", content });
  c.display.push({ role: "user", text, media: mediaIds, at: Date.now() });

  const llmId = getConfig().defaults.llm;
  const model = llmId.startsWith("anthropic:") ? splitModel(llmId).model : "claude-opus-5-5";
  const started = [];
  const toolLog = [];
  let reply = "";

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
