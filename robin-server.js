// Robin.ai server. Started by server.js, which restores Firebase data first.
import { cloudStatus, flushCloud } from "./lib/cloud.js";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { ROOT, MEDIA_DIR, getDb, saveDb, getConfig, setConfig, publicConfig, saveMedia, deleteMedia, uid } from "./lib/store.js";
import { MODELS } from "./lib/models.js";
import { providers } from "./lib/engine.js";
import { parseDataUri } from "./lib/util.js";
import * as F from "./lib/features.js";
import { sendMessage, getChat, TOOLS, runTool } from "./lib/agent.js";
import * as X from "./lib/extras.js";
import * as R from "./lib/research.js";
import * as Y from "./lib/extras2.js";
import { startJob } from "./lib/engine.js";
import { DEFAULT_COMFY_WORKFLOW } from "./providers/local.js";
import { brain, setupBrain } from "./lib/brain.js";
import { findComfyDesktop, hasComfy } from "./lib/launcher.js";
import { SERVER_MODE, PUBLIC_URL, MCP_TOKEN, SETUP_CODE, currentUser, requireAdmin, authRoute, accountRoute, mcpAllowed, mediaAllowed, originOk, cors, HOSTED_ORIGINS, needsSetupNow } from "./lib/auth.js";

const PORT = Number(process.env.PORT) || 4477;
const HOST = process.env.HOST || "127.0.0.1";
// Listening for other devices (or PUBLIC_URL set) turns on server mode: accounts are always required there (see DEPLOY.md).
const PUBLIC = path.join(ROOT, "public");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ico": "image/x-icon",
};

const send = (res, code, body) => {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 300 * 1024 * 1024) throw new Error("Upload too large (300 MB max)");
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function serveFile(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { error: "not found" });
    const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
    const range = req.headers.range;
    if (range && /^bytes=/.test(range)) {
      const [s, e] = range.replace("bytes=", "").split("-");
      const start = Number(s) || 0;
      const end = e ? Number(e) : st.size - 1;
      res.writeHead(206, { "content-type": type, "content-range": `bytes ${start}-${end}/${st.size}`, "accept-ranges": "bytes", "content-length": end - start + 1 });
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { "content-type": type, "content-length": st.size, "accept-ranges": "bytes", "cache-control": file.startsWith(MEDIA_DIR) ? "max-age=31536000" : "no-cache" });
      fs.createReadStream(file).pipe(res);
    }
  });
}

const jobView = (j) => j && { ...j, media: j.outputs.map((id) => getDb().media.find((m) => m.id === id)).filter(Boolean) };

// ---------- routes ----------
const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp(`^${pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`), fn });

route("GET", "/api/state", ({ user }) => {
  const db = getDb();
  const admin = user.role === "owner" || user.role === "admin";
  const config = publicConfig();
  // Members can use every tool but never see key fragments.
  if (!admin) for (const k of Object.keys(config.keys || {})) if (config.keys[k]) config.keys[k] = "••••";
  return {
    remote: { on: SERVER_MODE, url: PUBLIC_URL || null, mcpToken: SERVER_MODE && admin ? MCP_TOKEN : null },
    cloud: admin ? cloudStatus() : { enabled: cloudStatus().enabled },
    config,
    models: MODELS,
    brands: db.brands,
    activeBrandId: db.activeBrandId,
    actors: db.actors,
    flows: db.flows,
    flowTemplates: F.FLOW_TEMPLATES,
    pihScenes: F.PIH_SCENES,
    ffmpeg: F.ffmpegAvailable(),
    defaultComfyWorkflow: DEFAULT_COMFY_WORKFLOW,
    memories: db.memories,
    skills: db.skills,
    starterSkills: X.STARTER_SKILLS,
    competitors: db.competitors.map((c) => ({ ...c, reports: (c.reports || []).slice(0, 1) })),
    traits: Y.TRAITS,
    blastScenes: Y.BLAST_SCENES,
    carouselStyles: Object.fromEntries(Object.entries(Y.CAROUSEL_STYLES).map(([k, v]) => [k, v.name])),
    nodeTypes: Y.NODE_TYPES,
    canvases: (db.canvases || []).map((c) => ({ id: c.id, name: c.name, nodes: c.nodes.length, updatedAt: c.updatedAt })),
    projects: db.projects.map((p) => ({ id: p.id, name: p.name, clips: p.clips.length, updatedAt: p.updatedAt || p.createdAt })),
    counts: { media: db.media.length, running: db.jobs.filter((j) => j.status === "running").length },
  };
});

route("POST", "/api/config", ({ body, user }) => {
  requireAdmin(user);
  const patch = structuredClone(body);
  // Masked keys ("••••1234") mean "unchanged".
  if (patch.keys) for (const [k, v] of Object.entries(patch.keys)) if (typeof v === "string" && v.startsWith("••••")) delete patch.keys[k];
  setConfig(patch);
  return { config: publicConfig() };
});

// Local brain status (Settings → Local) and a button to set it up now.
route("GET", "/api/brain", async () => ({ ...brain, comfy: hasComfy(), comfyDesktop: !!findComfyDesktop() }));
route("POST", "/api/brain/setup", async ({ user }) => {
  requireAdmin(user);
  setupBrain({ force: true });
  return { ...brain };
});

route("POST", "/api/test/:provider", async ({ params, user }) => {
  requireAdmin(user);
  const p = providers[params.provider];
  if (!p?.test) {
    if (params.provider === "anthropic") {
      const msg = await providers.anthropic.chat({ model: "claude-haiku-5-5", maxTokens: 64, messages: [{ role: "user", content: "Reply with: OK" }] });
      return { ok: true, message: `OK - Claude replied "${providers.anthropic.textOf(msg).slice(0, 40)}"` };
    }
    throw new Error("No test for this provider");
  }
  return { ok: true, message: await p.test() };
});

route("GET", "/api/voices", async () => ({ voices: await providers.elevenlabs.voices() }));

// media
route("GET", "/api/media", ({ query }) => {
  const kind = query.get("kind");
  const source = query.get("source");
  const limit = Number(query.get("limit")) || 300;
  return { media: getDb().media.filter((m) => (!kind || m.kind === kind) && (!source || m.source === source)).slice(0, limit) };
});
route("POST", "/api/upload", ({ body }) => {
  const d = parseDataUri(body.dataUrl);
  if (!d) throw new Error("Expected a base64 data URL");
  // Images made in the browser on the user's GPU are saved like uploads, tagged so the library shows where they came from.
  const gpu = body.source === "gpu";
  return { media: saveMedia(d.buffer, d.mime, { prompt: body.name || "upload", source: gpu ? "your-gpu" : "upload", ...(gpu ? { model: "local:browser-gpu", meta: { seed: body.seed, aspect: body.aspect } } : {}) }) };
});
route("DELETE", "/api/media/:id", ({ params }) => (deleteMedia(params.id), { ok: true }));

// jobs
route("GET", "/api/jobs", ({ query }) => {
  const ids = query.get("ids");
  const jobs = ids ? ids.split(",").map((id) => getDb().jobs.find((j) => j.id === id)).filter(Boolean) : getDb().jobs.slice(0, Number(query.get("limit")) || 30);
  return { jobs: jobs.map(jobView) };
});
route("GET", "/api/jobs/:id", ({ params }) => ({ job: jobView(getDb().jobs.find((j) => j.id === params.id)) }));

// studio + tools
route("POST", "/api/studio/image", ({ body }) => ({ job: F.studioImage(body) }));
route("POST", "/api/studio/video", ({ body }) => ({ job: F.studioVideo(body) }));
route("POST", "/api/enhance", ({ body }) => F.enhancePrompt(body));
route("POST", "/api/scripts", ({ body }) => F.writeScripts(body));
route("POST", "/api/hooks", ({ body }) => F.writeHooks(body));
route("POST", "/api/product-in-hand", ({ body }) => ({ job: F.productInHand(body) }));
route("POST", "/api/edit", ({ body }) => ({ job: F.magicEdit(body) }));
route("POST", "/api/lookalike", ({ body }) => ({ job: F.lookalike(body) }));
route("POST", "/api/copylab/analyze", ({ body }) => F.analyzeAd(body));
route("POST", "/api/copylab/remake", ({ body }) => F.remakeAd(body));
route("POST", "/api/talking-actor", ({ body }) => ({ job: F.talkingActor(body) }));
route("POST", "/api/stitch", ({ body }) => {
  if (!F.ffmpegAvailable()) throw new Error("ffmpeg not found. Install it (winget install ffmpeg) or set its path in Settings.");
  return { media: saveMedia(F.stitch(body.mediaIds), "video/mp4", { prompt: "Stitched video", model: "ffmpeg", source: "stitch" }) };
});

// actors
route("POST", "/api/actors/generate", ({ body }) => ({ job: F.createActors(body) }));
route("POST", "/api/actors", ({ body }) => {
  const db = getDb();
  const a = { id: body.id || uid("a_"), name: body.name || "Actor", mediaId: body.mediaId, description: body.description || "", voice: body.voice || "", createdAt: Date.now() };
  db.actors = [a, ...db.actors.filter((x) => x.id !== a.id)];
  saveDb();
  return { actor: a, actors: db.actors };
});
route("DELETE", "/api/actors/:id", ({ params }) => {
  const db = getDb();
  db.actors = db.actors.filter((a) => a.id !== params.id);
  saveDb();
  return { actors: db.actors };
});

// brands
route("POST", "/api/brands", ({ body }) => {
  const db = getDb();
  const b = { ...body, id: body.id || uid("b_"), createdAt: body.createdAt || Date.now() };
  db.brands = [b, ...db.brands.filter((x) => x.id !== b.id)];
  if (!db.activeBrandId) db.activeBrandId = b.id;
  saveDb();
  return { brand: b, brands: db.brands, activeBrandId: db.activeBrandId };
});
route("DELETE", "/api/brands/:id", ({ params }) => {
  const db = getDb();
  db.brands = db.brands.filter((b) => b.id !== params.id);
  if (db.activeBrandId === params.id) db.activeBrandId = db.brands[0]?.id || null;
  saveDb();
  return { brands: db.brands, activeBrandId: db.activeBrandId };
});
route("POST", "/api/brands/active", ({ body }) => {
  getDb().activeBrandId = body.id || null;
  saveDb();
  return { activeBrandId: getDb().activeBrandId };
});

// flows
route("POST", "/api/flows/run", ({ body }) => ({ job: F.runFlow(body) }));
route("POST", "/api/flows", ({ body }) => {
  const db = getDb();
  const f = { id: body.id || uid("f_"), name: body.name || "My flow", description: body.description || "", inputs: body.inputs || ["text"], steps: body.steps || [], createdAt: Date.now() };
  db.flows = [f, ...db.flows.filter((x) => x.id !== f.id)];
  saveDb();
  return { flow: f, flows: db.flows };
});
route("DELETE", "/api/flows/:id", ({ params }) => {
  const db = getDb();
  db.flows = db.flows.filter((f) => f.id !== params.id);
  saveDb();
  return { flows: db.flows };
});

// agent chat
route("GET", "/api/chats", () => ({ chats: getDb().chats.map((c) => ({ id: c.id, title: c.title, createdAt: c.createdAt })) }));
route("GET", "/api/chats/:id", ({ params }) => {
  const c = getChat(params.id);
  if (!c) throw new Error("Chat not found");
  return { chat: { id: c.id, title: c.title, display: c.display } };
});
route("DELETE", "/api/chats/:id", ({ params }) => {
  getDb().chats = getDb().chats.filter((c) => c.id !== params.id);
  saveDb();
  return { ok: true };
});
route("POST", "/api/chat", ({ body }) => sendMessage(body));

// research (web-powered, run as background jobs because they take a minute or two)
function researchJob(type, query, fn) {
  return startJob(`research-${type}`, query, async (ctx) => {
    ctx.progress(10, "Searching the web…");
    const timer = setInterval(() => ctx.progress(Math.min(90, ctx.job.progress + 4), "Reading sources…"), 6000);
    try {
      const r = await fn();
      getDb().research.unshift({ id: uid("rs_"), type, query, data: r.data, text: r.data ? "" : r.text, sources: r.sources, createdAt: Date.now() });
      getDb().research = getDb().research.slice(0, 200);
      saveDb();
      return r;
    } finally {
      clearInterval(timer);
    }
  });
}
route("POST", "/api/research/discover", ({ body }) => ({ job: researchJob("discover", body, () => R.discover(body)) }));
route("POST", "/api/research/xray", ({ body }) => ({ job: researchJob("xray", body, () => R.xray(body)) }));
route("POST", "/api/research/reviews", ({ body }) => ({ job: researchJob("reviews", body, () => R.reviews(body)) }));
route("GET", "/api/research", ({ query }) => ({ items: getDb().research.filter((r) => !query.get("type") || r.type === query.get("type")).slice(0, 50) }));
route("DELETE", "/api/research/:id", ({ params }) => ((getDb().research = getDb().research.filter((r) => r.id !== params.id)), saveDb(), { ok: true }));
route("POST", "/api/competitors", ({ body }) => {
  const db = getDb();
  const c = { reports: [], ...db.competitors.find((x) => x.id === body.id), name: body.name, website: body.website || "", notes: body.notes || "", id: body.id || uid("cp_"), createdAt: body.createdAt || Date.now() };
  db.competitors = [c, ...db.competitors.filter((x) => x.id !== c.id)];
  saveDb();
  return { competitor: c };
});
route("GET", "/api/competitors/:id", ({ params }) => ({ competitor: getDb().competitors.find((c) => c.id === params.id) }));
route("DELETE", "/api/competitors/:id", ({ params }) => ((getDb().competitors = getDb().competitors.filter((c) => c.id !== params.id)), saveDb(), { ok: true }));
route("POST", "/api/competitors/:id/scan", ({ params }) => ({ job: startJob("radar-scan", { id: params.id }, async (ctx) => (ctx.progress(10, "Scanning the web…"), R.radarScan(params.id))) }));

// scenes, actor swap, dubbing, captions, sound, enhance
route("POST", "/api/scenes/plan", ({ body }) => X.planScenes(body));
route("POST", "/api/scenes/build", ({ body }) => ({ job: X.buildScenes(body) }));
route("POST", "/api/switch-actor", ({ body }) => ({ job: X.switchActor(body) }));
route("POST", "/api/dub", ({ body }) => ({ job: X.dubVideo(body) }));
route("POST", "/api/captions", ({ body }) => ({ job: X.captionVideo(body) }));
route("POST", "/api/transcribe", async ({ body }) => {
  const t = await X.transcribe(body.mediaId);
  const segments = body.chunk ? X.chunkCaptions(t.segments, body.words || 4) : t.segments;
  return { ...t, segments, srt: X.toSrt(segments) };
});
route("POST", "/api/sound/sfx", ({ body }) => ({ job: X.soundEffect(body) }));
route("POST", "/api/sound/music", ({ body }) => ({ job: X.music(body) }));
route("POST", "/api/sound/voiceover", ({ body }) => ({ job: X.voiceover(body) }));
route("POST", "/api/sound/auto", ({ body }) => ({ job: X.autoSound(body) }));
route("POST", "/api/sound/mix", ({ body }) => ({ job: X.mixAudio(body) }));
route("POST", "/api/enhance-media", ({ body }) => ({ job: X.enhance(body) }));

// timeline projects
route("GET", "/api/projects/:id", ({ params }) => ({ project: getDb().projects.find((p) => p.id === params.id) }));
route("POST", "/api/projects", ({ body }) => ({ project: X.saveProject(body) }));
route("DELETE", "/api/projects/:id", ({ params }) => ((getDb().projects = getDb().projects.filter((p) => p.id !== params.id)), saveDb(), { ok: true }));
route("POST", "/api/projects/:id/export", ({ params }) => {
  const p = getDb().projects.find((x) => x.id === params.id);
  if (!p) throw new Error("Project not found");
  return { job: X.exportProject(p) };
});

// video tools, voice-driven actors, blasts, carousels
route("POST", "/api/video/extend", ({ body }) => ({ job: Y.extendVideo(body) }));
route("POST", "/api/video/merge", ({ body }) => ({ job: Y.mergeVideos(body) }));
route("POST", "/api/video/remove-bg", ({ body }) => ({ job: Y.removeVideoBg(body) }));
route("POST", "/api/talking-voice", ({ body }) => ({ job: Y.talkingVoice(body) }));
route("POST", "/api/actors/blast", ({ body }) => ({ job: Y.ugcBlast(body) }));
route("POST", "/api/actors/scene-blast", ({ body }) => ({ job: Y.sceneBlast(body) }));
route("POST", "/api/carousel", ({ body }) => ({ job: Y.carousel(body) }));
route("POST", "/api/research/ads", ({ body }) => ({ job: researchJob("ads", body, () => R.adFinder(body)) }));
route("POST", "/api/projects/auto-edit", async ({ body }) => ({ project: await Y.autoEdit(body) }));
route("POST", "/api/projects/:id/instruct", async ({ params, body }) => ({ project: await Y.editByInstruction({ projectId: params.id, instruction: body.instruction }) }));

// canvas flows
route("GET", "/api/canvases/:id", ({ params }) => ({ canvas: (getDb().canvases || []).find((c) => c.id === params.id) }));
route("POST", "/api/canvases", ({ body }) => ({ canvas: Y.saveCanvas(body) }));
route("DELETE", "/api/canvases/:id", ({ params }) => ((getDb().canvases = (getDb().canvases || []).filter((c) => c.id !== params.id)), saveDb(), { ok: true }));
route("POST", "/api/canvases/build", async ({ body }) => Y.buildCanvas(body));
route("POST", "/api/canvases/run", ({ body }) => ({ job: Y.runCanvas(body) }));

// memories & skills
route("POST", "/api/memories", ({ body }) => ({ memory: X.addMemory(body.text), memories: getDb().memories }));
route("DELETE", "/api/memories/:id", ({ params }) => (X.deleteMemory(params.id), { memories: getDb().memories }));
route("POST", "/api/skills", ({ body }) => ({ skill: X.saveSkill(body), skills: getDb().skills }));
route("DELETE", "/api/skills/:id", ({ params }) => (X.deleteSkill(params.id), { skills: getDb().skills }));

// usage
route("GET", "/api/usage", ({ query }) => {
  const days = Number(query.get("days") || 30);
  const since = Date.now() - days * 864e5;
  const rows = getDb().usage.filter((u) => u.at >= since);
  const by = (k) => Object.values(rows.reduce((acc, u) => ((acc[u[k]] ||= { key: u[k], cost: 0, count: 0 }), (acc[u[k]].cost += u.cost), acc[u[k]].count++, acc), {})).sort((a, b) => b.cost - a.cost);
  const daily = {};
  for (const u of rows) daily[new Date(u.at).toISOString().slice(0, 10)] = (daily[new Date(u.at).toISOString().slice(0, 10)] || 0) + u.cost;
  return { total: rows.reduce((a, u) => a + u.cost, 0), count: rows.length, byProvider: by("provider"), byModel: by("model").slice(0, 15), daily, recent: rows.slice(0, 40) };
});

// ---------- MCP connector: lets Claude Desktop / Claude Code use Robin's tools ----------
async function mcp(req, res, url) {
  if (!originOk(req)) return send(res, 403, { error: "forbidden origin" });
  if (!mcpAllowed(req, url)) {
    res.writeHead(401, { "content-type": "application/json", "www-authenticate": 'Bearer realm="robin"' });
    return res.end(JSON.stringify({ error: "Missing or wrong token. Send Authorization: Bearer <your Robin MCP token>." }));
  }
  if (req.method !== "POST") {
    res.writeHead(405, { allow: "POST" });
    return res.end();
  }
  const msg = await readBody(req);
  const reply = async (m) => {
    if (m.id === undefined) return null; // notification
    const ok = (result) => ({ jsonrpc: "2.0", id: m.id, result });
    switch (m.method) {
      case "initialize":
        return ok({ protocolVersion: m.params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "robin-ai", title: "Robin.ai", version: "1.0.0" }, instructions: "Robin.ai is the user's local UGC ad studio. Use these tools to generate images, videos, talking actors, captions and dubs. Videos return a job id: use check_job." });
      case "ping":
        return ok({});
      case "tools/list":
        return ok({ tools: TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.input_schema })) });
      case "tools/call":
        try {
          const out = await runTool(m.params.name, m.params.arguments || {});
          const base = PUBLIC_URL || `http://localhost:${PORT}`;
          let text = JSON.stringify(out, null, 2).replace(/"\/media\/([^"?]+)"/g, (_, f) => `"${base}/media/${f}"`);
          if (SERVER_MODE) text = text.replace(/("https?:\/\/[^"]+\/media\/[^"?]+)"/g, `$1?key=${MCP_TOKEN}"`);
          return ok({ content: [{ type: "text", text }] });
        } catch (e) {
          return ok({ content: [{ type: "text", text: `Error: ${e.message}` }], isError: true });
        }
      default:
        return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } };
    }
  };
  const out = Array.isArray(msg) ? (await Promise.all(msg.map(reply))).filter(Boolean) : await reply(msg);
  if (!out || (Array.isArray(out) && !out.length)) {
    res.writeHead(202);
    return res.end();
  }
  return send(res, 200, out);
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = decodeURIComponent(url.pathname);
  try {
    if (cors(req, res)) return;
    if (p === "/login") return redirect(res, "/");
    if (p === "/mcp") return await mcp(req, res, url);
    if (p.startsWith("/media/")) {
      if (!mediaAllowed(req, url)) return send(res, 401, { error: "Sign in first" });
      return serveFile(req, res, path.join(MEDIA_DIR, path.basename(p)));
    }
    if (p.startsWith("/api/")) {
      if (!originOk(req)) return send(res, 403, { error: "forbidden origin" });
      // Sign-in endpoints work without a session.
      if (p.startsWith("/api/auth/") && p !== "/api/auth/settings") {
        const body = req.method === "POST" ? await readBody(req) : {};
        const r = await authRoute(req, p, body);
        if (!r) return send(res, 404, { error: `No route ${req.method} ${p}` });
        res.writeHead(r.status, { "content-type": "application/json", "cache-control": "no-store", ...(r.cookie ? { "set-cookie": r.cookie } : {}) });
        return res.end(JSON.stringify(r.body));
      }
      const user = currentUser(req);
      if (!user) return send(res, 401, { error: "Sign in first", login: true });
      const body = req.method === "POST" || req.method === "DELETE" ? await readBody(req) : {};
      const acct = await accountRoute(req, p, body, user);
      if (acct) return send(res, 200, acct);
      const r = routes.find((x) => x.method === req.method && x.re.test(p));
      if (!r) return send(res, 404, { error: `No route ${req.method} ${p}` });
      const params = r.re.exec(p).groups || {};
      const out = await r.fn({ params, body, query: url.searchParams, req, user });
      return send(res, 200, out);
    }
    // The page itself holds no secrets; it shows the sign-in screen when the API says so.
    const file = path.normalize(path.join(PUBLIC, p === "/" ? "index.html" : p));
    if (!file.startsWith(PUBLIC)) return send(res, 403, { error: "forbidden" });
    if (!fs.existsSync(file)) return serveFile(req, res, path.join(PUBLIC, "index.html"));
    return serveFile(req, res, file);
  } catch (e) {
    if (!e.status) console.error(`[${req.method} ${p}]`, e.message);
    return send(res, e.status || 500, { error: e.message || String(e), ...(e.extra || {}) });
  }
});

function redirect(res, to) {
  res.writeHead(302, { location: to, "cache-control": "no-store" });
  res.end();
}

server.requestTimeout = 0;
server.headersTimeout = 0;
server.listen(PORT, HOST, () => {
  console.log(`\n  🐦 Robin.ai is running →  ${PUBLIC_URL || `http://localhost:${PORT}`}${SERVER_MODE ? "  (sign-in required)" : ""}\n`);
  if (needsSetupNow()) console.log(SERVER_MODE ? `  First run: open the link above and create the owner account. Setup code: ${SETUP_CODE}\n` : "  First run: open the link above and create your Robin account.\n");
  if (HOSTED_ORIGINS.length) console.log(`  Online interface allowed: ${HOSTED_ORIGINS.join(", ")} (generation still runs here)\n`);
  if (!Object.values(getConfig().keys).some(Boolean)) console.log("  First run: open Settings in the app and paste your API keys.\n");
  setupBrain().then(() => brain.state !== "skipped" && brain.state !== "off" && console.log(`  Brain: ${brain.message}\n`));
  const c = cloudStatus();
  if (c.enabled) console.log(`  Firebase backup: on (project ${c.project})${c.restored.length ? `, restored ${c.restored.join(", ")}` : ""}${c.lastError ? ` - problem: ${c.lastError}` : ""}\n`);
  else console.log(process.env.ROBIN_FIREBASE === "off" ? "  Firebase backup: off (ROBIN_FIREBASE=off)\n" : `  Firebase backup: off (no key file in ${c.keyDir})\n`);
});

// Save the last changes to Firebase before exiting (Ctrl+C or a stop).
let stopping = false;
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    if (stopping) return;
    stopping = true;
    await Promise.race([flushCloud(), new Promise((r) => setTimeout(r, 8000))]);
    process.exit(0);
  });
}
