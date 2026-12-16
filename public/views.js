import { VIDEO_FORMATS } from "./formats.js";
import {
  S, api, mediaUrl, h, md, tagify, toast, busy, handoff, go, track, openModal, uploadFile, pickMedia, mediaEl, mediaSlot, multiSlots,
  modelSelect, keyOk, chipGroup, aspectChips, field, ACTIONS, mediaCard, jobInto, copyBtn, refreshState, esc, icon, dialog, confirmBox,
} from "./core.js";

export const page = (title, lead, ...kids) => h("div.view-inner", h("h1", title), lead && h("p.lead", lead), ...kids);
export const resultsPanel = (title = "Results") => {
  const grid = h("div.media-grid.lg", h("div.empty", "Your generations will appear here."));
  return { grid, el: h("div.card", h("div.row.between", h("h2", title)), grid) };
};
const enhanceBtn = (ta, kind) =>
  h("button.btn.sm", { title: "Let Claude turn your idea into a detailed prompt", onclick: (e) => busy(e.currentTarget, async () => { if (!ta.value.trim()) return toast("Write an idea first"); ta.value = (await api("/api/enhance", { body: { prompt: ta.value, kind } })).prompt; }) }, "✨ Enhance");

// ============================================================ HOME
export function home(root) {
  const ta = h("textarea", { placeholder: "Make 3 TikTok UGC ads for my vitamin gummies - a busy mom, a gym guy and a student…" });
  const send = () => {
    if (!ta.value.trim()) return ta.focus();
    handoff.set("agent", { text: ta.value });
    go("agent");
  };
  ta.addEventListener("keydown", (e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && send());
  const tools = [
    ["agent", "agent", "Robin Agent", "Chat with Claude - it plans, writes and generates for you."],
    ["talking", "talking", "Talking Actors", "Your actor says your script, with voice + lip sync."],
    ["product", "product", "Product in Hand", "Put your product in a creator's hands - any angle."],
    ["studio", "studio", "Studio", "Every image & video model in one place."],
    ["actors", "actors", "AI Actors", "Cast consistent, realistic UGC creators."],
    ["scripts", "scripts", "Script Lab", "Hooks and full UGC scripts with emotion tags."],
    ["copylab", "copylab", "CopyLab", "Break down a winning ad and remake it for you."],
    ["editor", "editor", "Magic Editor", "Swap background, outfit, lighting by text."],
    ["lookalike", "lookalike", "Lookalike", "Recreate any reference scene with a new person."],
    ["canvas", "flows", "Flows", "Connect nodes on a canvas and run them."],
    ["scenes", "scenes", "Scene Builder", "One idea → storyboard → multi-scene video."],
    ["switchActor", "switch", "Switch Actor", "Swap the person in a winning video."],
    ["timeline", "timeline", "Editor", "Trim, text, music and captions → MP4."],
    ["dub", "dub", "Dubbing", "Translate any talking video, lip-synced."],
    ["sound", "sound", "Sound", "Voiceovers, SFX, music and AI foley."],
    ["discover", "discover", "Discover", "Live trends, hooks and formats in your niche."],
    ["radar", "radar", "Radar", "Watch competitors' offers and ads."],
    ["reviews", "reviews", "Review Miner", "Real customer words turned into hooks."],
  ];
  const conns = ["anthropic", "google", "openai", "fal", "replicate", "elevenlabs"];
  const modelCount = Object.values(S.models).flat().length;
  const stat = (ico, label, value, note) => h("div.card.stat-card", h("div.row.between", h("span.ico-wrap", icon(ico)), h("span.small.muted", label)), h("div.big", value), h("div.small.muted", note));
  const statCreations = stat("chart", "Creations", "–", "images, videos & voiceovers");
  const tbody = h("tbody", h("tr", h("td", { colspan: 5 }, h("div.empty", "Nothing yet - try the Studio or ask Robin."))));

  root.append(
    h(
      "div.view-inner",
      h("div.home-head", h("div", h("h1", "Creative Overview"), h("p.lead", { style: { margin: 0 } }, "Your scripts, actors, images and videos - all in one place."))),
      h(
        "div.hero-row",
        h(
          "div.hero",
          h("div.live", h("span.dots", h("span", icon("studio", 15)), h("span", icon("video", 15))), `Studio · ${modelCount} models live`),
          h("h1", "Make your next ", h("i", "winning"), " ad"),
          h("div.sub", "Claude writes it. Nano Banana, Veo, Sora and Kling shoot it."),
          h("div.composer", ta, h("div.row.between", h("div.row", { style: { gap: "6px" } }, ...conns.map((c) => h("span.badge", { class: keyOk(c) ? "ok" : "" }, c))), h("button.btn.primary", { onclick: send }, "Ask Robin ", icon("arrow", 16)))),
        ),
        h(
          "div.stack",
          statCreations,
          h("div.grid.cols-2", stat("agent", "Providers", `${conns.filter(keyOk).length}/${conns.length}`, h("a", { href: "#/settings" }, "Manage keys")), stat("actors", "Actors", String(S.actors.length), h("a", { href: "#/actors" }, "Cast more"))),
        ),
      ),
      h(
        "div.card",
        h("div.row.between", h("div.row", h("span.ico-wrap", { style: { width: "34px", height: "34px", borderRadius: "10px", background: "var(--panel2)", display: "grid", placeItems: "center" } }, icon("library", 17)), h("h2", { style: { margin: 0 } }, "Recent Creations")), h("a.btn.sm", { href: "#/library" }, "Open library")),
        h("table.t", { style: { marginTop: "14px" } }, h("thead", h("tr", h("th", { style: { width: "34px" } }, ""), h("th", "Creation"), h("th", "Type"), h("th", "Model"), h("th", "Created"))), tbody),
      ),
      h("h2", { style: { margin: "28px 0 14px" } }, "Tools"),
      h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" } }, tools.map(([r, ico, t, d]) => h("a.tool-card", { href: `#/${r}` }, h("div.ico", icon(ico, 20)), h("b", t), h("span", d)))),
    ),
  );
  if (!conns.some(keyOk)) toast("Welcome! Nothing is connected yet, so Robin uses free local models: ComfyUI for images and an open-source brain for text. Add API keys in Settings for cloud models.");
  api("/api/media?limit=8").then(({ media }) => {
    api("/api/media?limit=100000").then((all) => (statCreations.querySelector(".big").textContent = all.media.length));
    if (!media.length) return;
    tbody.replaceChildren(
      ...media.map((m, i) =>
        h(
          "tr",
          { style: { cursor: "pointer" }, onclick: () => lightboxOf(m) },
          h("td", i === 0 ? h("span.check", "✓") : h("span.dash")),
          h("td", h("div.prow", h("span.pthumb", m.kind === "audio" ? h("div", { style: { color: "#fff", display: "grid", placeItems: "center", height: "100%" } }, "♪") : mediaEl(m)), h("span", (m.prompt || m.source).slice(0, 70), h("small", m.id.toUpperCase().replace("M_", "RBN-"))))),
          h("td", h("span.badge", m.kind)),
          h("td.muted", (m.model || m.source).split(":").pop()),
          h("td.muted", new Date(m.createdAt).toLocaleDateString()),
        ),
      ),
    );
  });
}
const lightboxOf = (m) => import("./core.js").then((c) => c.lightbox(m));

// ============================================================ AGENT
export function agent(root) {
  let chatId = null;
  let attachments = [];
  const list = h("div.chat-list");
  const thread = h("div.thread");
  const ta = h("textarea", { placeholder: "Ask Robin anything… (Ctrl+Enter to send)", style: { minHeight: "60px" } });
  const attachRow = h("div.attach-row");
  const sendBtn = h("button.btn.primary", "Send ➜");

  const renderAttach = () => attachRow.replaceChildren(...attachments.map((m) => h("div.att", m.kind === "image" ? h("img", { src: m.url }) : m.kind === "video" ? h("video", { src: m.url, muted: true, preload: "metadata" }) : h("span.badge", m.kind), h("button", { onclick: () => ((attachments = attachments.filter((x) => x !== m)), renderAttach()) }, "✕"))));
  const avatar = () => h("div.av", h("img", { src: "logo.svg", width: 32, height: 32, alt: "Robin" }));
  const attach = async (kind = "any") => {
    const m = await pickMedia({ kind, title: kind === "video" ? "Attach the ad video" : undefined });
    if (m && !attachments.some((x) => x.id === m.id)) attachments.push(m);
    renderAttach();
    ta.focus();
  };
  // Claude when there's a key, otherwise the free model on this PC
  const brainName = () => {
    const d = S.config.defaults?.llm || "";
    const [p, ...rest] = d.split(":");
    return !d || p === "local" || !keyOk(p) ? "local AI on this PC" : rest.join(":") || d;
  };
  const userMedia = (d) => d.media.map((id, i) => {
    const src = mediaUrl(`/media/${id}`);
    return (d.mediaKinds?.[i] || "image") === "video" ? h("video", { src, muted: true, controls: true, preload: "metadata" }) : h("img", { src, onerror: (e) => e.target.remove() });
  });

  const renderMsg = (d) => {
    if (d.role === "user") return h("div.msg.user", d.text, d.media?.length ? h("div.msg-media", userMedia(d)) : null);
    const body = h("div.body", { html: md(d.text) });
    if (d.tools?.length) body.prepend(h("div.tools", d.tools.map((t) => h("span.badge", { class: t.ok ? "accent" : "bad", title: JSON.stringify(t.input).slice(0, 400) }, `⚙ ${t.tool}`))));
    if (d.jobs?.length) {
      const grid = h("div.media-grid");
      body.append(grid);
      api(`/api/jobs?ids=${d.jobs.join(",")}`).then(({ jobs }) => jobs.forEach((j) => (j.status === "done" ? grid.append(...j.media.map((m) => mediaCard(m))) : jobInto(grid, j))));
    }
    return h("div.msg.assistant", avatar(), body);
  };

  const loadList = async () => {
    const { chats } = await api("/api/chats");
    list.replaceChildren(
      h("button.btn.block", { style: { marginBottom: "8px", padding: "9px" }, onclick: () => openChat(null) }, "＋ New chat"),
      ...chats.map((c) =>
        h(
          "div.item",
          { class: c.id === chatId ? "on" : "", onclick: () => openChat(c.id) },
          h("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, c.title),
          h("span", { title: "Delete", onclick: async (e) => { e.stopPropagation(); if (!(await confirmBox("Delete this chat?", "The conversation is removed. This can't be undone."))) return; await api(`/api/chats/${c.id}`, { method: "DELETE" }); if (chatId === c.id) openChat(null); else loadList(); } }, "✕"),
        ),
      ),
    );
  };

  const intro = () =>
    h(
      "div.msg.assistant",
      avatar(),
      h(
        "div.body",
        { html: md("Hey, I'm **Robin** - your UGC creative director. Tell me the product and the goal, and I'll write hooks and scripts, cast actors, generate images and start videos for you.\n\nTry:\n- *Write 5 hooks for my skincare serum and make an image for the best one*\n- *Take the attached product photo and make 3 product-in-hand shots, then animate the best one*\n- *Make a 20s talking-actor video of a fitness girl reviewing my protein powder*") },
        h("div.label", { style: { marginTop: "12px" } }, "Or start from a format"),
        h("div.chips", ...VIDEO_FORMATS.map((f) => h("span.chip", { title: f.blurb, onclick: () => { ta.value = f.brief; ta.focus(); if (f.attach && !attachments.some((m) => m.kind === f.attach)) attach(f.attach); } }, f.name)), h("a.chip", { href: "#/formats" }, "All formats →")),
      ),
    );

  const openChat = async (id) => {
    chatId = id;
    thread.replaceChildren(intro());
    if (id) {
      const { chat } = await api(`/api/chats/${id}`);
      thread.append(...chat.display.map(renderMsg));
      thread.scrollTop = thread.scrollHeight;
    }
    loadList();
  };

  const send = async () => {
    const text = ta.value.trim();
    if (!text && !attachments.length) return;
    const mediaIds = attachments.map((m) => m.id);
    const hasVideo = attachments.some((m) => m.kind === "video");
    thread.append(renderMsg({ role: "user", text, media: mediaIds, mediaKinds: attachments.map((m) => m.kind) }));
    const typing = h("div.msg.assistant", avatar(), h("div.stack", { style: { gap: "6px" } }, h("div.typing", h("i"), h("i"), h("i")), hasVideo ? h("span.small.muted", "Watching your video first - this takes about a minute…") : null));
    thread.append(typing);
    thread.scrollTop = thread.scrollHeight;
    ta.value = "";
    attachments = [];
    renderAttach();
    sendBtn.disabled = true;
    try {
      const r = await api("/api/chat", { body: { chatId, text, mediaIds } });
      typing.replaceWith(renderMsg({ role: "assistant", text: r.reply, jobs: r.jobs, tools: r.tools }));
      if (!chatId) {
        chatId = r.chatId;
        loadList();
      }
    } catch (e) {
      typing.replaceWith(h("div.msg.assistant", avatar(), h("div.body", h("p", { style: { color: "var(--bad)" } }, "⚠ " + e.message))));
    } finally {
      sendBtn.disabled = false;
      thread.scrollTop = thread.scrollHeight;
    }
  };
  sendBtn.onclick = send;
  ta.addEventListener("keydown", (e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && send());
  // paste a copied picture or video straight into the message
  ta.addEventListener("paste", async (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => /^(image|video)\//.test(f.type));
    if (!files.length) return;
    e.preventDefault();
    for (const f of files) {
      try {
        attachments.push(await uploadFile(f));
        renderAttach();
      } catch (err) {
        toast(err.message, "bad");
      }
    }
  });

  root.append(
    h(
      "div.chat-wrap",
      list,
      h(
        "div.chat-main",
        thread,
        h(
          "div.chat-compose",
          attachRow,
          h("div.composer", { style: { padding: "8px" } }, ta, h("div.row.between", h("button.btn.ghost.sm", { onclick: () => attach("any") }, "📎 Attach"), h("div.row", h("span.small.muted", `Brain: ${brainName()}`), sendBtn))),
        ),
      ),
    ),
  );
  openChat(null);
  const pre = handoff.take("agent");
  if (pre) {
    ta.value = pre.text || "";
    if (pre.media) {
      attachments = [pre.media];
      renderAttach();
    }
    if (pre.text && !pre.hold) send();
  }
}

// ============================================================ STUDIO
export function studio(root) {
  const pre = handoff.take("studio") || {};
  let mode = pre.mode || "image";
  const res = resultsPanel();
  const left = h("div.card.stack");
  const tabs = h("div.tabs");

  const build = () => {
    tabs.replaceChildren(...["image", "video"].map((m) => h("div.tab", { class: m === mode ? "on" : "", onclick: () => { mode = m; build(); loadRecent(); } }, icon(m === "image" ? "studio" : "video", 16), m === "image" ? "Image" : "Video")));
    const ta = h("textarea", { placeholder: mode === "image" ? "Describe the image… e.g. a 25-year-old woman in a cozy kitchen holding a green smoothie, laughing" : 'Describe the video… e.g. she takes a sip, looks at the camera and says "okay this actually slaps"', value: pre.prompt || "", style: { minHeight: "130px" } });
    pre.prompt = "";
    const model = modelSelect(mode, "");
    const aspect = aspectChips("9:16", mode === "video" ? ["9:16", "16:9", "1:1", "4:3", "3:4", "21:9"] : ["9:16", "1:1", "4:5", "3:4", "2:3", "16:9", "4:3", "3:2", "21:9"]);
    const ugc = h("input", { type: "checkbox", checked: true });
    left.replaceChildren(tabs);
    if (mode === "image") {
      const n = chipGroup([[1, "1"], [2, "2"], [4, "4"]], 1);
      const refs = multiSlots({ max: 4, label: "Ref" });
      if (pre.ref) refs.slots[0].set(pre.ref), (pre.ref = null);
      left.append(
        field("Prompt", ta),
        h("div.row", enhanceBtn(ta, "image")),
        field("Model", model),
        field("Aspect ratio", aspect),
        field("Images", n),
        field("Reference images", refs, "product, actor, style - optional"),
        h("label.toggle", ugc, "Authentic UGC phone-camera look"),
        h("button.btn.primary.block", { onclick: async (e) => { if (!ta.value.trim()) return toast("Write a prompt first"); const { job } = await busy(e.currentTarget, () => api("/api/studio/image", { body: { prompt: ta.value, model: model.value || undefined, aspect: aspect.value, n: n.value, refIds: refs.values.map((m) => m.id), ugc: ugc.checked } })); jobInto(res.grid, job, { count: n.value }); } }, "Generate image"),
      );
    } else {
      const start = mediaSlot({ label: "Start frame (optional)", value: pre.image || null });
      pre.image = null;
      const end = mediaSlot({ label: "End frame (optional)" });
      const dur = chipGroup([[5, "5s"], [8, "8s"], [10, "10s"], [12, "12s"], [15, "15s"], [20, "20s"]], 8);
      left.append(
        field("Prompt", ta),
        h("div.row", enhanceBtn(ta, "video")),
        field("Model", model),
        h("div.grid.cols-2", field("Start frame", start), field("End frame", end, "Veo, Kling, Seedance…")),
        field("Aspect ratio", aspect),
        field("Duration", dur, "each model supports its own lengths"),
        h("div.small.muted", "Veo 3.x and Sora 2 generate speech + sound. Put dialogue in quotes."),
        h("button.btn.primary.block", { onclick: async (e) => { if (!ta.value.trim()) return toast("Write a prompt first"); const { job } = await busy(e.currentTarget, () => api("/api/studio/video", { body: { prompt: ta.value, model: model.value || undefined, aspect: aspect.value, duration: dur.value, imageId: start.value?.id, lastFrameId: start.value && end.value ? end.value.id : undefined } })); jobInto(res.grid, job); } }, "Generate video"),
      );
    }
  };
  const loadRecent = () => api(`/api/media?kind=${mode}&limit=24`).then(({ media }) => { if (media.length && res.grid.querySelector(".empty")) res.grid.replaceChildren(...media.map((m) => mediaCard(m))); });
  build();
  loadRecent();
  root.append(page("Studio", "Every image and video model in one place. Pick a model, write a prompt, add references.", h("div.split", left, res.el)));
}

// ============================================================ TALKING ACTORS
export function talking(root) {
  const pre = handoff.take("talking") || {};
  const res = resultsPanel();
  const actor = mediaSlot({ label: "Actor photo", value: pre.actor || null });
  const actorPicker = h("div.chips", S.actors.map((a) => h("span.chip", { onclick: async () => { const { media } = await api(`/api/media?limit=1000`); const m = media.find((x) => x.id === a.mediaId); if (m) actor.set(m); } }, a.name)));
  const script = h("textarea", { style: { minHeight: "170px" }, value: pre.script || "", placeholder: "[excited] Okay I need to talk about this… [pause] I've tried like five of these and this is the only one that actually worked." });
  const mode = chipGroup([["native", "🎙 Native voice (Veo / Sora)"], ["lipsync", "👄 Voice + lip-sync"], ["voice", "🎤 Your recording"]], "native");
  const videoModel = modelSelect("video", "", (m) => m.audio);
  const ttsModel = modelSelect("tts", "");
  const voice = h("input", { type: "text", placeholder: "Voice (OpenAI: alloy, nova, coral… / ElevenLabs voice id)", value: S.config.defaults?.voice || "" });
  const setting = h("input", { type: "text", placeholder: "sitting in their car, parked, daytime", value: pre.setting || "" });
  const language = h("input", { type: "text", value: "English" });
  const words = h("span.small.muted");
  const count = () => {
    const w = script.value.replace(/\[[^\]]+\]/g, "").trim().split(/\s+/).filter(Boolean).length;
    words.textContent = `${w} words ≈ ${Math.round(w / 2.4)}s · ${Math.max(1, Math.ceil(w / 19))} clip(s) in native mode`;
  };
  script.oninput = count;
  count();
  const scriptField = h("div.stack", field("Script", script, "use [emotion] tags"), h("div.row.between", words, h("button.btn.sm", { onclick: () => go("scripts") }, "✍ Write with Claude")));
  const nativeBox = h("div.stack", field("Video model (with speech)", videoModel), h("div.small.muted", S.ffmpeg ? "Long scripts are split into ~8s clips and stitched automatically (ffmpeg found)." : "Long scripts are split into ~8s clips. Install ffmpeg to auto-stitch them."));
  const lipBox = h("div.stack", { style: { display: "none" } }, field("Voice model", ttsModel), field("Voice", voice), h("div.small.muted", "Uses the lip-sync model from Settings → Defaults (fal.ai)."));
  const method = chipGroup([["sts", "Change my voice"], ["audio", "Use audio as-is"]], "sts");
  const audio = mediaSlot({ label: "Voice recording / audio", kind: "audio" });
  const avatarModel = modelSelect("lipsync", "");
  const voiceIn = h("input", { type: "text", placeholder: "ElevenLabs voice id", value: S.config.defaults?.voice || "" });
  const behavior = h("input", { type: "text", placeholder: "optional: emotion, gestures, camera (e.g. excited, leans in, handheld)" });
  const voiceBox = h("div.stack", { style: { display: "none" } }, field("Method", method, "voice changer uses ElevenLabs"), field("Audio", audio), field("Actor model", avatarModel, "OmniHuman = most expressive"), field("Behavior", behavior), field("Voice (for voice changer)", voiceIn));
  mode.el.addEventListener("click", () => {
    nativeBox.style.display = mode.value === "native" ? "" : "none";
    lipBox.style.display = mode.value === "lipsync" ? "" : "none";
    voiceBox.style.display = mode.value === "voice" ? "" : "none";
    scriptField.style.display = mode.value === "voice" ? "none" : "";
  });
  const left = h(
    "div.card.stack",
    field("Actor", actor),
    S.actors.length ? field("Or pick a saved actor", actorPicker) : h("a.small", { href: "#/actors", style: { color: "var(--accent2)" } }, "＋ Create AI actors"),
    field("Mode", mode),
    scriptField,
    nativeBox,
    lipBox,
    voiceBox,
    field("Setting", setting),
    field("Language", language),
    h("button.btn.primary.block", { onclick: async (e) => { if (mode.value === "voice") { if (!actor.value) return toast("Pick an actor"); if (!audio.value) return toast("Add your recording"); const { job } = await busy(e.currentTarget, () => api("/api/talking-voice", { body: { actorId: actor.value.id, method: method.value, audioId: audio.value.id, voice: voiceIn.value || undefined, model: avatarModel.value || undefined, prompt: behavior.value } })); return jobInto(res.grid, job); } if (!script.value.trim()) return toast("Write a script"); const { job } = await busy(e.currentTarget, () => api("/api/talking-actor", { body: { actorId: actor.value?.id, script: script.value, mode: mode.value, videoModel: videoModel.value || undefined, ttsModel: ttsModel.value || undefined, voice: voice.value || undefined, setting: setting.value, language: language.value } })); jobInto(res.grid, job); } }, "Generate talking video"),
  );
  api("/api/media?limit=30").then(({ media }) => { const v = media.filter((m) => m.source.startsWith("talking")); if (v.length) res.grid.replaceChildren(...v.map((m) => mediaCard(m))); });
  root.append(page("Talking Actors", "Pick an actor, paste a script, and get a selfie-style UGC video with real voice, emotion and lip sync - in any language.", h("div.split", left, res.el)));
}

// ============================================================ PRODUCT IN HAND
export function product(root) {
  const pre = handoff.take("product") || {};
  const res = resultsPanel();
  const prod = mediaSlot({ label: "Product photo (clean, front-facing)", value: pre.product || null });
  const actor = mediaSlot({ label: "Actor (optional)", value: pre.actor || null });
  const desc = h("input", { type: "text", placeholder: "or describe: a fit woman in her 30s, athleisure, ponytail" });
  const scenes = chipGroup(Object.keys(S.pihScenes).map((k) => [k, k]), ["holding", "using", "closeup"], { multi: true });
  const custom = h("input", { type: "text", placeholder: "custom scene, e.g. applying it in a bathroom mirror" });
  const extra = h("input", { type: "text", placeholder: "extra direction (outfit, mood, season…)" });
  const model = modelSelect("image", "", (m) => m.refs);
  const aspect = aspectChips("9:16");
  const left = h(
    "div.card.stack",
    h("div.grid.cols-2", field("Product", prod), field("Actor", actor)),
    field("Actor description", desc, "when no actor image"),
    field("Shots", scenes),
    field("Custom shot", custom),
    field("Extra direction", extra),
    field("Model", model, "needs a model that takes reference images"),
    field("Aspect ratio", aspect),
    h("button.btn.primary.block", { onclick: async (e) => { if (!prod.value) return toast("Add a product photo"); const sc = [...scenes.value, ...(custom.value.trim() ? [custom.value.trim()] : [])]; if (!sc.length) return toast("Pick at least one shot"); const { job } = await busy(e.currentTarget, () => api("/api/product-in-hand", { body: { productId: prod.value.id, actorId: actor.value?.id, actorDescription: desc.value, scenes: sc, extra: extra.value, model: model.value || undefined, aspect: aspect.value } })); jobInto(res.grid, job, { count: sc.length }); } }, "Generate product shots"),
  );
  api("/api/media?source=product-in-hand&limit=24").then(({ media }) => media.length && res.grid.replaceChildren(...media.map((m) => mediaCard(m))));
  root.append(page("Product in Hand", "Your exact product - label, logo and all - held, worn or used by a creator. Then hit ▶ Animate to turn any shot into a video.", h("div.split", left, res.el)));
}

// ============================================================ ACTORS
export function actors(root) {
  const res = resultsPanel("New castings");
  const saved = h("div.media-grid");
  const traits = {
    gender: chipGroup(["woman", "man", "non-binary person"], "woman"),
    age: chipGroup(["18-24", "25-34", "35-44", "45-60", "60+"], "25-34"),
    look: chipGroup(["Latina", "Black", "white", "East Asian", "South Asian", "Middle Eastern", "mixed"], ""),
    vibe: chipGroup(["girl-next-door", "gym/fitness", "busy parent", "student", "professional", "outdoorsy", "glam", "techy"], "girl-next-door"),
  };
  const extra = h("input", { type: "text", placeholder: "extra details: curly hair, freckles, oversized hoodie…" });
  const count = chipGroup([[1, "1"], [2, "2"], [4, "4"]], 4);
  const model = modelSelect("image", "");
  const describe = () => [`${traits.age.value} year old`, traits.look.value, traits.gender.value, traits.vibe.value && `${traits.vibe.value} vibe`, extra.value].filter(Boolean).join(", ");

  const renderSaved = async () => {
    await refreshState();
    const { media } = await api("/api/media?limit=2000");
    const byId = Object.fromEntries(media.map((m) => [m.id, m]));
    saved.replaceChildren(
      ...(S.actors.length
        ? S.actors.map((a) => {
            const m = byId[a.mediaId];
            return h(
              "div.mcard",
              h("div.thumb", { onclick: () => m && ACTIONS.talk?.(m) }, m ? mediaEl(m) : h("div.audio-ico", "?")),
              h("div.meta", h("b", { style: { color: "var(--text)" } }, a.name), " · ", a.description),
              h("div.acts", m && h("button.btn", { onclick: () => ACTIONS.talk(m) }, "🗣 Talk"), m && h("button.btn", { onclick: () => ACTIONS.product(null, m) }, "🛍 Product"), m && h("button.btn", { onclick: () => ACTIONS.edit(m) }, "✎ Edit"), h("button.btn.danger", { onclick: async () => { if (!(await confirmBox(`Remove ${a.name}?`, "The actor is removed from your cast. The image stays in your library.", { ok: "Remove" }))) return; await api(`/api/actors/${a.id}`, { method: "DELETE" }); renderSaved(); } }, "🗑")),
            );
          })
        : [h("div.empty", "No saved actors yet. Cast some on the left, then press ☺ Actor on the ones you like.")]),
    );
  };
  const left = h(
    "div.card.stack",
    field("Gender", traits.gender),
    field("Age", traits.age),
    field("Look", traits.look),
    field("Vibe", traits.vibe),
    field("Details", extra),
    field("How many", count),
    field("Model", model),
    h("button.btn.primary.block", { onclick: async (e) => { const { job } = await busy(e.currentTarget, () => api("/api/actors/generate", { body: { description: describe(), count: count.value, model: model.value || undefined } })); jobInto(res.grid, job, { count: count.value }); } }, "Cast actors"),
    h("hr.sep"),
    h("button.btn", { onclick: async () => { const m = await pickMedia({ kind: "image", title: "Upload your own actor photo" }); ACTIONS.actor(m, renderSaved); } }, "⬆ Use my own photo"),
  );
  root.append(page("AI Actors", "Cast realistic creators once, reuse them everywhere - talking videos, product shots and edits keep the same face.", h("div.split", left, h("div.stack", h("div.card", h("h2", "Your actors"), saved), res.el))));
  renderSaved();
}

// ============================================================ MAGIC EDITOR
export function editor(root) {
  const pre = handoff.take("editor") || {};
  const res = resultsPanel("Edits");
  const src = mediaSlot({ label: "Image to edit", value: pre.image || null });
  const ref = mediaSlot({ label: "Extra reference (optional)" });
  const ins = h("textarea", { placeholder: "e.g. change the background to a sunny beach at golden hour" });
  const quick = [
    "Swap the background to a cozy modern living room",
    "Relight as warm golden-hour sunlight through a window",
    "Change the outfit to a black oversized hoodie",
    "Make it look like it was shot at night with phone flash",
    "Remove any text, logos or watermarks",
    "Make the person smile and look straight at the camera",
    "Put the product from the reference image in their hand",
    "Turn it into a mirror selfie in a gym",
  ];
  const model = modelSelect("image", "", (m) => m.edit);
  const left = h(
    "div.card.stack",
    field("Image", src),
    field("Instruction", ins),
    h("div.chips", quick.map((q) => h("span.chip", { onclick: () => (ins.value = q) }, q))),
    field("Reference", ref),
    field("Model", model, "edit-capable models"),
    h("button.btn.primary.block", { onclick: async (e) => { if (!src.value || !ins.value.trim()) return toast("Add an image and an instruction"); const { job } = await busy(e.currentTarget, () => api("/api/edit", { body: { mediaId: src.value.id, instruction: ins.value, model: model.value || undefined, refIds: ref.value ? [ref.value.id] : [] } })); jobInto(res.grid, job); } }, "Apply edit"),
  );
  api("/api/media?source=magic-edit&limit=24").then(({ media }) => media.length && res.grid.replaceChildren(...media.map((m) => mediaCard(m))));
  root.append(page("Magic Editor", "Edit any image with plain words - background, lighting, outfit, framing - while keeping the person and product identical.", h("div.split", left, res.el)));
}

// ============================================================ LOOKALIKE
export function lookalike(root) {
  const res = resultsPanel("Recreations");
  const ref = mediaSlot({ label: "Reference scene" });
  const actor = mediaSlot({ label: "Your actor (optional)" });
  const product = mediaSlot({ label: "Your product (optional)" });
  const changes = h("input", { type: "text", placeholder: "changes: make it winter, swap the drink for my product…" });
  const model = modelSelect("image", "");
  const sceneOut = h("div.prompt-box", { style: { display: "none" } });
  const left = h(
    "div.card.stack",
    field("Reference", ref),
    h("div.grid.cols-2", field("Actor", actor), field("Product", product)),
    field("Changes", changes),
    field("Model", model),
    h("div.small.muted", "Robin reads the scene (pose, framing, light, props) and rebuilds it with a different person - so you get the vibe without copying anyone."),
    h("button.btn.primary.block", { onclick: async (e) => { if (!ref.value) return toast("Add a reference image"); const { job } = await busy(e.currentTarget, () => api("/api/lookalike", { body: { mediaId: ref.value.id, actorId: actor.value?.id, productId: product.value?.id, changes: changes.value, model: model.value || undefined } })); jobInto(res.grid, job, { onDone: (j) => { if (j.result?.scene) { sceneOut.style.display = ""; sceneOut.textContent = j.result.scene; } } }); } }, "Recreate scene"),
    sceneOut,
  );
  root.append(page("Lookalike", "Drop any reference photo and recreate the same setting, outfit and camera angle with a new, original person - or with your own actor.", h("div.split", left, res.el)));
}

// ============================================================ SCRIPT LAB
export function scriptCard(s, { extra } = {}) {
  const text = s.script || "";
  return h(
    "div.script-card",
    h("div.row.between", h("b", s.title || "Script"), s.angle && h("span.badge.accent", s.angle)),
    s.hook && h("div.hook", "“", s.hook, "”"),
    h("div.script-text", { html: tagify(text) }),
    s.cta && h("div.small", h("b", "CTA: "), s.cta),
    (s.actor || s.setting) && h("dl.kv", s.actor && [h("dt", "Actor"), h("dd", s.actor)], s.setting && [h("dt", "Setting"), h("dd", s.setting)], s.broll?.length && [h("dt", "B-roll"), h("dd", s.broll.join(" · "))], s.caption && [h("dt", "Caption"), h("dd", s.caption)]),
    h("div.row", copyBtn(text, "Copy script"), h("button.btn.sm.primary", { onclick: () => { handoff.set("talking", { script: text, setting: s.setting || "" }); go("talking"); } }, "🗣 Make talking video"), h("button.btn.sm", { onclick: () => { handoff.set("studio", { mode: "image", prompt: `${s.actor || "A relatable creator"} ${s.setting ? `in ${s.setting}` : ""}, filming a selfie video, mid-sentence, natural expression` }); go("studio"); } }, "🖼 Make actor shot"), extra),
  );
}

export function scripts(root) {
  const out = h("div.grid.cols-2", h("div.empty", { style: { gridColumn: "1/-1" } }, "Scripts appear here."));
  const hooksOut = h("div.stack");
  const product = h("textarea", { placeholder: "What are we selling? e.g. Glow Drops - vitamin C face serum, $29, fades dark spots in 4 weeks, vegan", style: { minHeight: "80px" } });
  const format = h("select", ["testimonial", "problem → solution", "unboxing / first impressions", "POV", "get ready with me (GRWM)", "before / after", "3 reasons why (listicle)", "street interview", "founder story", "us vs them", "storytime", "day in my life"].map((f) => h("option", f)));
  const platform = chipGroup(["TikTok", "Instagram Reels", "YouTube Shorts", "Meta Ads"], "TikTok");
  const seconds = chipGroup([[15, "15s"], [30, "30s"], [45, "45s"], [60, "60s"]], 30);
  const count = chipGroup([[1, "1"], [3, "3"], [5, "5"]], 3);
  const language = h("input", { type: "text", value: "English" });
  const audience = h("input", { type: "text", placeholder: "who's watching? e.g. women 25-40 with sensitive skin" });
  const notes = h("input", { type: "text", placeholder: "anything else: mention the 20% code ROBIN20, keep it funny…" });
  const left = h(
    "div.card.stack",
    field("Product / offer", product, S.activeBrandId ? "brand context is added automatically" : ""),
    field("Format", format),
    field("Platform", platform),
    h("div.grid.cols-2", field("Length", seconds), field("Scripts", count)),
    field("Audience", audience),
    field("Language", language),
    field("Notes", notes),
    h("button.btn.primary.block", { onclick: (e) => busy(e.currentTarget, async () => { const r = await api("/api/scripts", { body: { product: product.value, format: format.value, platform: platform.value, seconds: seconds.value, count: count.value, language: language.value, audience: audience.value, notes: notes.value } }); out.replaceChildren(...r.scripts.map((s) => scriptCard(s))); }) }, "✍ Write scripts"),
    h("button.btn", { onclick: (e) => busy(e.currentTarget, async () => { const r = await api("/api/hooks", { body: { product: product.value, count: 12, notes: notes.value } }); hooksOut.replaceChildren(h("h2", "Hooks"), h("table.t", h("tr", h("th", "Hook"), h("th", "Type"), h("th", "First frame"), h("th", "")), r.hooks.map((x) => h("tr", h("td", x.hook), h("td", h("span.badge", x.type || "")), h("td.muted", x.visual || ""), h("td", copyBtn(x.hook, "")))))); }) }, "🎣 Generate 12 hooks"),
  );
  root.append(page("Script Lab", "Claude writes UGC scripts that sound like a real person - with hooks, emotion tags, CTA, B-roll and captions. One click sends a script to Talking Actors.", h("div.split", left, h("div.stack", h("div.card", hooksOut), out))));
}

// ============================================================ COPYLAB
export function copylab(root) {
  let analysis = null;
  const vid = mediaSlot({ label: "Upload the ad video (≤19 MB)", kind: "video" });
  const yt = h("input", { type: "url", placeholder: "…or paste a YouTube / Shorts link" });
  const product = h("input", { type: "text", placeholder: "Remake it for… (leave empty to use active brand)" });
  const notes = h("input", { type: "text", placeholder: "notes for the remake" });
  const out = h("div.stack");
  const remakeOut = h("div.stack");

  const renderAnalysis = (a) => {
    out.replaceChildren(
      h("div.card.stack", h("h2", "Breakdown"), h("p", a.summary || ""), a.hook && h("div", h("div.label", "Hook"), h("div.hook", { style: { fontSize: "16px", fontWeight: 650 } }, "“", a.hook.text, "”"), h("div.muted.small", a.hook.why)), a.structure && h("div", h("div.label", "Structure"), h("span.badge.accent", a.structure)), a.whyItWorks?.length && h("div", h("div.label", "Why it works"), h("ul", a.whyItWorks.map((x) => h("li", x)))), a.improvements?.length && h("div", h("div.label", "How to beat it"), h("ul", a.improvements.map((x) => h("li", x))))),
      a.scenes?.length && h("div.card", h("h2", "Scenes"), h("table.t", h("tr", h("th", "Time"), h("th", "Shot"), h("th", "Visual"), h("th", "Audio"), h("th", "Purpose")), a.scenes.map((s) => h("tr", h("td", s.t), h("td", s.shot), h("td", s.visual), h("td", s.audio), h("td", h("span.badge", s.purpose)))))),
      a.transcript?.length && h("div.card", h("div.row.between", h("h2", "Transcript"), copyBtn(a.transcript.map((t) => t.text).join(" "))), h("table.t", a.transcript.map((t) => h("tr", h("td.muted", { style: { width: "60px" } }, t.t), h("td", t.text))))),
    );
  };
  const left = h(
    "div.card.stack",
    field("Winning ad", vid),
    field("YouTube link", yt),
    h("button.btn.primary.block", { onclick: (e) => busy(e.currentTarget, async () => { if (!vid.value && !yt.value.trim()) return toast("Upload a video or paste a link"); analysis = await api("/api/copylab/analyze", { body: { mediaId: vid.value?.id, youtube: yt.value.trim() || undefined } }); renderAnalysis(analysis); }) }, "🔬 Analyze ad"),
    h("hr.sep"),
    field("Remake for", product),
    field("Notes", notes),
    h("button.btn.block", { onclick: (e) => busy(e.currentTarget, async () => { if (!analysis) return toast("Analyze an ad first"); const r = await api("/api/copylab/remake", { body: { analysis, product: product.value, notes: notes.value } }); remakeOut.replaceChildren(h("h2", "Your remakes"), ...r.scripts.map((s) => { const grid = h("div.media-grid"); return h("div.stack", scriptCard(s), s.scenes?.length && h("div.card", h("h3", "Scene shots"), h("div.stack", s.scenes.map((sc) => h("div.row.between", h("div", { style: { flex: 1 } }, h("b", sc.shot || "Shot"), h("div.small.muted", sc.imagePrompt)), h("button.btn.sm", { onclick: async () => { const { job } = await api("/api/studio/image", { body: { prompt: sc.imagePrompt, ugc: true, aspect: "9:16" } }); jobInto(grid, job); } }, "🖼 Generate")))), grid)); })); }) }, "♻ Remake for my brand"),
    h("div.small.muted", "Video analysis uses Gemini (needs a Google key). Remakes use your default brain model."),
  );
  root.append(page("CopyLab", "Drop a competitor's winning ad. Get the transcript, hook, scene-by-scene breakdown and why it works - then remake it for your product with fresh words.", h("div.split", left, h("div.stack", out, remakeOut))));
}

// ============================================================ FLOWS
export function flows(root) {
  let current = null;
  const list = h("div.stack", { style: { gap: "8px" } });
  const editor = h("div.stack");
  const res = h("div.media-grid");
  const stepTypes = [["text", "✍ Text (LLM)"], ["image", "🖼 Image"], ["edit", "✎ Edit image"], ["video", "🎬 Video"], ["tts", "🎙 Voice (TTS)"], ["lipsync", "👄 Lip-sync"]];
  const kindFor = { text: "llm", image: "image", edit: "image", video: "video", tts: "tts", lipsync: "lipsync" };

  const renderList = () =>
    list.replaceChildren(
      h("div.label", "Templates"),
      ...S.flowTemplates.map((t) => h("div.tool-card", { onclick: () => open(structuredClone(t), true) }, h("b", t.name), h("span", t.description))),
      h("div.label", { style: { marginTop: "10px" } }, "My flows"),
      ...(S.flows.length ? S.flows.map((f) => h("div.tool-card", { onclick: () => open(structuredClone(f)) }, h("b", f.name), h("span", `${f.steps.length} steps`))) : [h("div.small.muted", "Save a flow to see it here.")]),
      h("button.btn", { onclick: () => open({ name: "New flow", description: "", inputs: ["text"], steps: [{ type: "text", prompt: "{{input_text}}" }] }) }, "＋ New flow"),
    );

  const open = (f, isTemplate = false) => {
    current = f;
    if (isTemplate) delete current.id;
    const name = h("input", { type: "text", value: f.name });
    const inText = h("textarea", { placeholder: "Input text → available as {{input_text}}", style: { minHeight: "70px" } });
    const inImg = mediaSlot({ label: "Input image" });
    const stepsBox = h("div.stack", { style: { gap: "10px" } });
    const renderSteps = () =>
      stepsBox.replaceChildren(
        ...f.steps.flatMap((s, i) => {
          const type = h("select", stepTypes.map(([v, l]) => h("option", { value: v, selected: v === s.type }, l)));
          const prompt = h("textarea", { value: s.prompt || "", style: { minHeight: "70px" }, placeholder: "Prompt - use {{input_text}}, {{prev}}, {{step1}}…" });
          const model = modelSelect(kindFor[s.type], s.model || "");
          const useInput = h("input", { type: "checkbox", checked: !!s.useInput });
          type.onchange = () => ((s.type = type.value), (s.model = ""), renderSteps());
          prompt.oninput = () => (s.prompt = prompt.value);
          model.onchange = () => (s.model = model.value === "__custom" ? s.model : model.value);
          useInput.onchange = () => (s.useInput = useInput.checked);
          return [
            i ? h("div.flow-arrow", "↓") : null,
            h("div.flow-step.stack", { style: { gap: "8px" } }, h("div.row", h("div.num", i + 1), h("div", { style: { flex: 1 } }, type), h("div", { style: { flex: 1 } }, model), h("button.btn.ghost.sm", { onclick: () => (f.steps.splice(i, 1), renderSteps()) }, "✕")), prompt, ["image", "edit", "video", "lipsync"].includes(s.type) && h("label.toggle", useInput, "Use the flow's input image")),
          ];
        }),
      );
    renderSteps();
    editor.replaceChildren(
      h(
        "div.card.stack",
        h("div.row", h("div", { style: { flex: 1 } }, field("Flow name", name)), h("button.btn", { onclick: async () => { f.name = name.value; const r = await api("/api/flows", { body: f }); S.flows = r.flows; current.id = r.flow.id; renderList(); toast("Flow saved", "ok"); } }, "💾 Save"), f.id && h("button.btn.danger", { onclick: async () => { if (!(await confirmBox("Delete this recipe?", "This can't be undone."))) return; const r = await api(`/api/flows/${f.id}`, { method: "DELETE" }); S.flows = r.flows; renderList(); editor.replaceChildren(); } }, "🗑")),
        f.description && h("div.muted", f.description),
        h("div.grid.cols-2", field("Input text", inText), field("Input image", inImg)),
        h("div.label", "Steps"),
        stepsBox,
        h("button.btn", { onclick: () => (f.steps.push({ type: "image", prompt: "{{prev}}" }), renderSteps()) }, "＋ Add step"),
        h("button.btn.primary.block", { onclick: async (e) => { const { job } = await busy(e.currentTarget, () => api("/api/flows/run", { body: { name: name.value, steps: f.steps, inputText: inText.value, inputMediaId: inImg.value?.id } })); const textOut = h("div.prompt-box", { style: { display: "none" } }); res.before(textOut); jobInto(res, job, { onDone: (j) => { const texts = (j.result?.outputs || []).filter((o) => o.type === "text"); if (texts.length) { textOut.style.display = ""; textOut.textContent = texts.map((t) => `Step ${t.step}:\n${t.output}`).join("\n\n"); } } }); } }, "▶ Run flow"),
      ),
      h("div.card", h("h2", "Outputs"), res),
    );
  };
  renderList();
  root.append(page("Recipes", "Chain models into a repeatable pipeline - text → image → edit → video → voice → lip-sync. Each step can use the output of the step before it.", h("div.split", h("div.card", list), editor)));
  open(structuredClone(S.flowTemplates[0]), true);
}

// ============================================================ LIBRARY
export function library(root) {
  let kind = "";
  let selected = new Set();
  const grid = h("div.media-grid.lg");
  const tabs = h("div.tabs");
  const stitchBtn = h("button.btn", { disabled: true, onclick: async (e) => { const ids = [...selected]; await busy(e.currentTarget, async () => { const { media } = await api("/api/stitch", { body: { mediaIds: ids } }); grid.prepend(mediaCard(media)); toast("Stitched video saved", "ok"); }); } }, "⛓ Stitch selected videos");
  const load = async () => {
    tabs.replaceChildren(...[["", "All"], ["image", "Images"], ["video", "Videos"], ["audio", "Audio"]].map(([k, l]) => h("div.tab", { class: k === kind ? "on" : "", onclick: () => ((kind = k), load()) }, l)));
    const { media } = await api(`/api/media${kind ? `?kind=${kind}` : ""}`);
    selected = new Set();
    stitchBtn.disabled = true;
    grid.replaceChildren(
      ...(media.length
        ? media.map((m) => mediaCard(m, { selectable: m.kind === "video", onSelect: (mm, on) => { on ? selected.add(mm.id) : selected.delete(mm.id); stitchBtn.disabled = selected.size < 2; } }))
        : [h("div.empty", { style: { gridColumn: "1/-1" } }, "Nothing here yet.")]),
    );
  };
  root.append(page("Library", "Everything you've generated or uploaded. Files are saved on your PC in robin-ai/data/media.", h("div.row.between", tabs, h("div.row", S.ffmpeg ? stitchBtn : h("span.small.muted", "Install ffmpeg to stitch clips"), h("label.btn", "⬆ Upload", h("input", { type: "file", multiple: true, accept: "image/*,video/*,audio/*", style: { display: "none" }, onchange: async (e) => { for (const f of e.target.files) await uploadFile(f).catch((er) => toast(er.message, "bad")); load(); } })))), grid));
  load();
}

// ============================================================ BRAND BRAIN
export function brands(root) {
  const list = h("div.stack", { style: { gap: "8px" } });
  const form = h("div.card.stack");
  const open = (b = {}) => {
    const f = {};
    const inp = (k, ph, area) => (f[k] = h(area ? "textarea" : "input", { type: "text", value: b[k] || "", placeholder: ph, style: area ? { minHeight: "70px" } : {} }));
    form.replaceChildren(
      h("h2", b.id ? `Edit ${b.name}` : "New brand"),
      field("Brand name", inp("name", "Glow Labs")),
      field("Product(s)", inp("product", "Vitamin C serum, 30ml, $29 - fades dark spots, lightweight, vegan", true)),
      field("Target audience", inp("audience", "Women 25-40, sensitive skin, tried everything", true)),
      field("Brand voice / tone", inp("tone", "Friendly, honest, a little funny, never salesy")),
      field("Key benefits / USPs", inp("usps", "Visible results in 4 weeks, dermatologist tested, 60-day guarantee", true)),
      field("Offer / CTA", inp("offer", "20% off with code GLOW20 - link in bio")),
      field("Never say", inp("avoid", "cure, miracle, guaranteed results, competitor names")),
      h("div.row", h("button.btn.primary", { onclick: async () => { const body = { ...b, ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])) }; if (!body.name) return toast("Give it a name"); const r = await api("/api/brands", { body }); Object.assign(S, { brands: r.brands, activeBrandId: r.activeBrandId }); renderList(); window.dispatchEvent(new Event("robin:brands")); toast("Brand saved", "ok"); open(r.brand); } }, "💾 Save brand"), b.id && (b.id === S.activeBrandId ? h("button.btn", { title: "Robin stops adding this brand to scripts and prompts", onclick: async () => { await api("/api/brands/active", { body: { id: null } }); S.activeBrandId = null; renderList(); window.dispatchEvent(new Event("robin:brands")); open(b); toast("No active brand"); } }, "Stop using") : h("button.btn", { onclick: async () => { await api("/api/brands/active", { body: { id: b.id } }); S.activeBrandId = b.id; renderList(); window.dispatchEvent(new Event("robin:brands")); open(b); toast(`Robin is now writing for ${b.name}`, "ok"); } }, "★ Make active")), b.id && h("button.btn.danger", { onclick: async () => { if (!(await confirmBox(`Delete ${b.name}?`, "The brand and its settings are removed. Your creations stay in the library."))) return; const r = await api(`/api/brands/${b.id}`, { method: "DELETE" }); Object.assign(S, r); renderList(); open(); window.dispatchEvent(new Event("robin:brands")); } }, "🗑 Delete")),
    );
  };
  const renderList = () => list.replaceChildren(...S.brands.map((b) => h("div.tool-card", { onclick: () => open(b) }, h("div.row.between", h("b", b.name), b.id === S.activeBrandId && h("span.badge.ok", "active")), h("span", (b.product || "").slice(0, 90)))), h("button.btn", { onclick: () => open() }, "＋ New brand"));
  renderList();
  open(S.brands.find((b) => b.id === S.activeBrandId) || {});
  root.append(page("Brand Brain", "Tell Robin about your brand once. Every script, hook, remake and agent reply uses it automatically. The active brand shows at the bottom of the sidebar.", h("div.split", h("div.card", list), form)));
}

// ============================================================ SETTINGS
const PROVIDERS = [
  { id: "anthropic", name: "Anthropic - Claude", logo: "A", color: "#d97757", url: "https://console.anthropic.com/settings/keys", what: "Optional. Robin's brain (agent, research, scripts, hooks) runs on Claude with this key; without it, on your local model (Ollama, Settings → Local)." },
  { id: "google", name: "Google AI Studio - Gemini", logo: "G", color: "#4285f4", url: "https://aistudio.google.com/apikey", what: "Nano Banana + Imagen images, Veo 3 videos with voice, video analysis." },
  { id: "tavily", name: "Web search - Tavily", logo: "T", color: "#5b5bd6", url: "https://app.tavily.com/home", what: "Live web results for research and the Agent when Robin's brain is local. Free: 1,000 searches a month, no card." },
  { id: "brave", name: "Web search - Brave", logo: "B", color: "#fb542b", url: "https://api-dashboard.search.brave.com/app/keys", what: "Alternative to Tavily: Brave Search API key for live web results with the local brain." },
  { id: "vertex", name: "Google Vertex AI", logo: "V", color: "#34a853", url: "https://console.cloud.google.com/vertex-ai", what: "Optional: Gemini text and Nano Banana images bill to your Google Cloud account (and its free credits) instead. Vertex API keys don't cover Imagen or Veo - those still use the AI Studio key." },
  { id: "openai", name: "OpenAI", logo: "O", color: "#10a37f", url: "https://platform.openai.com/api-keys", what: "GPT Image, Sora 2 videos with audio, TTS voices, GPT text." },
  { id: "fal", name: "fal.ai", logo: "f", color: "#7c5cff", url: "https://fal.ai/dashboard/keys", what: "Kling, Seedance, Wan, Hailuo, FLUX, Seedream, lip-sync + avatars." },
  { id: "replicate", name: "Replicate", logo: "R", color: "#ea2804", url: "https://replicate.com/account/api-tokens", what: "Thousands of open models - type any owner/name as a custom model." },
  { id: "elevenlabs", name: "ElevenLabs", logo: "11", color: "#aaaaaa", url: "https://elevenlabs.io/app/settings/api-keys", what: "Premium, emotional voices for lip-sync talking actors." },
];

export function settings(root) {
  const c = S.config;
  const admin = !S.me || S.me.role === "owner" || S.me.role === "admin";
  if (!admin) {
    root.append(page("Settings", "", h("div.card.stack", h("b", "API keys and models are managed by the owner"), h("div.small.muted", "You can use every tool with the keys they connected. Your profile and password are on the Account page."), h("div.row", h("a.btn.sm", { href: "#/account" }, "Open my account")))));
    return;
  }
  const keyInputs = {};
  const conns = PROVIDERS.map((p) => {
    const input = (keyInputs[p.id] = h("input", { type: "password", value: c.keys[p.id] || "", placeholder: "Paste API key", autocomplete: "off" }));
    const status = h("span.badge", { class: c.keys[p.id] ? "ok" : "" }, c.keys[p.id] ? "saved" : "not set");
    // Disconnect: forget the saved key. With nothing connected, images are made with ComfyUI on this PC.
    const disc = h("button.btn.sm.ghost.conn-off", {
      style: { display: c.keys[p.id] ? "" : "none" },
      title: "Forget this key",
      onclick: async () => {
        if (!(await confirmBox(`Disconnect ${p.name}?`, "Robin forgets this key. Tools that used it switch to free local models where they can (ComfyUI for images, your local brain for text). You can paste a key again any time.", { ok: "Disconnect" }))) return;
        const old = input.value;
        input.value = "";
        try {
          await saveKeys();
          status.className = "badge";
          status.textContent = "not set";
          disc.style.display = "none";
          toast(`${p.name} disconnected`, "ok");
          window.dispatchEvent(new Event("robin:brands"));
        } catch (e) {
          input.value = old;
          toast(e.message, "bad");
        }
      },
    }, "Disconnect");
    // Save each key as soon as it's pasted or edited - no need to find the Save button.
    input.addEventListener("change", async () => {
      try {
        await saveKeys();
        const v = input.value.trim();
        status.className = v ? "badge ok" : "badge";
        status.textContent = v ? "saved ✓" : "not set";
        disc.style.display = v ? "" : "none";
        if (v) toast(`${p.name} key saved`, "ok");
        window.dispatchEvent(new Event("robin:brands"));
      } catch (e) {
        toast(e.message, "bad");
      }
    });
    return h(
      "div.card.conn",
      h("div.logo", { style: { color: p.color } }, p.logo),
      h(
        "div.stack",
        { style: { gap: "8px" } },
        h("div.row.between", h("b", p.name), h("div.row", { style: { gap: "6px" } }, disc, status)),
        h("div.small.muted", p.what),
        h("div.row", { style: { flexWrap: "nowrap" } }, input, h("button.btn.sm", { onclick: (e) => busy(e.currentTarget, async () => { await saveKeys(); try { const r = await api(`/api/test/${p.id}`, { body: {} }); status.className = "badge ok"; status.textContent = r.message; } catch (er) { status.className = "badge bad"; status.textContent = "failed"; throw er; } }) }, "Test"), h("a.btn.sm.ghost", { href: p.url, target: "_blank", rel: "noopener" }, "Get key ↗")),
      ),
    );
  });
  const saveKeys = async () => {
    const keys = Object.fromEntries(Object.entries(keyInputs).map(([k, el]) => [k, el.value.trim()]));
    const r = await api("/api/config", { body: { keys } });
    S.config = r.config;
  };

  const L = c.local;
  const loc = { ollamaUrl: h("input", { type: "text", value: L.ollamaUrl }), ollamaModel: h("input", { type: "text", value: L.ollamaModel }), a1111Url: h("input", { type: "text", value: L.a1111Url }), comfyUrl: h("input", { type: "text", value: L.comfyUrl }), comfyPath: h("input", { type: "text", value: L.comfyPath || "", placeholder: "found by itself if it is in your user folder" }), comfyIdleMinutes: h("select", ...[["0", "Right after the task"], ["5", "After 5 minutes unused"], ["15", "After 15 minutes unused"], ["-1", "Keep it running"]].map(([v, t]) => h("option", { value: v, selected: String(L.comfyIdleMinutes ?? 0) === v }, t))), ffmpegPath: h("input", { type: "text", value: L.ffmpegPath }), comfyWorkflow: h("textarea", { value: L.comfyWorkflow, placeholder: "Paste a ComfyUI workflow exported with “Save (API Format)”. Use {{prompt}}, {{negative}}, {{width}}, {{height}}, {{seed}} as placeholders. Leave empty for the built-in SDXL workflow.", style: { minHeight: "110px", fontFamily: "ui-monospace, monospace", fontSize: "12px" } }) };
  const localStatus = h("span.badge", "not checked");
  loc.brain = h("select", [["auto", "Auto - Ollama, else ComfyUI"], ["ollama", "Ollama only"], ["comfyui", "ComfyUI only (Qwen3 text model)"]].map(([v, t]) => h("option", { value: v, selected: (L.brain || "auto") === v }, t)));
  loc.autoBrain = h("select", [["on", "On - install it by itself"], ["off", "Off"]].map(([v, t]) => h("option", { value: v, selected: (L.autoBrain === false ? "off" : "on") === v }, t)));
  const brainLine = h("div.small.muted", "Checking the brain…");
  const brainBtn = h("button.btn.sm", { style: { display: "none" }, onclick: (e) => busy(e.currentTarget, async () => { await api("/api/brain/setup", { body: {} }); pollBrain(); }) }, "Set up now");
  const pollBrain = async () => {
    try {
      const b = await api("/api/brain");
      brainLine.textContent = b.message || (b.comfy ? "Brain setup hasn't run yet." : "No ComfyUI on this PC.");
      brainLine.className = "small " + (b.state === "ready" ? "ok-text" : b.state === "error" ? "bad-text" : "muted");
      brainBtn.style.display = ["ready", "installing", "downloading"].includes(b.state) ? "none" : "";
      if (["installing", "downloading"].includes(b.state) && brainLine.isConnected) setTimeout(pollBrain, 3000);
    } catch {}
  };
  setTimeout(pollBrain, 50);

  const D = c.defaults;
  const defs = {
    llm: modelSelect("llm", D.llm, undefined, { allowDefault: false }),
    vision: modelSelect("llm", D.vision, (m) => m.provider !== "local", { allowDefault: false }),
    image: modelSelect("image", D.image, undefined, { allowDefault: false }),
    edit: modelSelect("image", D.edit, (m) => m.edit, { allowDefault: false }),
    video: modelSelect("video", D.video, undefined, { allowDefault: false }),
    tts: modelSelect("tts", D.tts, undefined, { allowDefault: false }),
    lipsync: modelSelect("lipsync", D.lipsync, undefined, { allowDefault: false }),
    voice: h("input", { type: "text", value: D.voice }),
    effort: h("select", ["low", "medium", "high", "xhigh", "max"].map((e) => h("option", { selected: e === D.effort }, e))),
  };
  const voiceList = h("div.chips");

  const saveAll = async (e) =>
    busy(e.currentTarget, async () => {
      await saveKeys();
      const r = await api("/api/config", {
        body: {
          local: Object.fromEntries(Object.entries(loc).map(([k, el]) => [k, k === "comfyIdleMinutes" ? Number(el.value) : k === "autoBrain" ? el.value === "on" : el.value])),
          defaults: Object.fromEntries(Object.entries(defs).map(([k, el]) => [k, el.value])),
        },
      });
      S.config = r.config;
      toast("Settings saved", "ok");
    });

  const cl = S.cloud || {};
  const when = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
  const cloudCard = h(
    "div.card.stack",
    { style: { gap: "6px", marginTop: "12px" } },
    h("div.row", h("b", "Firebase backup"), h("span.badge" + (cl.enabled && !cl.lastError ? ".ok" : ""), { style: { marginLeft: "auto" } }, cl.enabled ? (cl.lastError ? "problem" : "on") : "off")),
    cl.enabled
      ? h(
          "div.small.muted",
          cl.lastError
            ? `Can't reach Firebase right now: ${cl.lastError}. Robin keeps working and retries every 30 seconds.`
            : `Accounts, settings, API keys, brands and history are saved to Firestore in project ${cl.project}${cl.lastSync ? ` (last saved ${when(cl.lastSync)})` : ""}. A new computer with the same key gets them back on start. Images and videos stay on this computer.`,
        )
      : h(
          "div.small.muted",
          "Off. To turn it on: Firebase console → Project settings → Service accounts → Generate new private key, move the downloaded .json file into ",
          h("code", cl.keyDir || "~/.robin"),
          ", then restart Robin.",
        ),
  );
  root.append(
    page(
      "Settings",
      cl.enabled
        ? "Keys are stored on this computer (robin-ai/data/config.json) and backed up to your Firebase. They are only ever sent to the provider they belong to."
        : "Keys are stored only on this computer (robin-ai/data/config.json) and sent only to the provider they belong to. Add as many or as few as you like.",
      h("a.card.row.acct-link", { href: "#/account" }, h("div.stack", { style: { gap: "3px" } }, h("b", "Account & team"), h("div.small.muted", "Sign in with Google, invite people, roles, passwords")), h("span.btn.sm", { style: { marginLeft: "auto" } }, "Open →")),
      cloudCard,
      h("h2", { style: { marginTop: "24px" } }, "Connections"),
      h("div.grid.cols-2", conns),
      h("h2", { style: { marginTop: "24px" } }, "Local models (free, on your PC)"),
      h(
        "div.card.stack",
        h("div.row.between", h("div.small.muted", "Ollama for text, ComfyUI or Automatic1111/Forge for images and videos. Robin starts ComfyUI and Ollama by itself when you pick them."), h("button.btn.sm", { onclick: (e) => busy(e.currentTarget, async () => { const r = await api("/api/test/local", { body: {} }); localStatus.textContent = r.message; }) }, "Check"), localStatus),
        h("div.grid.cols-2", field("Ollama URL", loc.ollamaUrl), field("Ollama model", loc.ollamaModel), field("Automatic1111 / Forge URL", loc.a1111Url), field("ComfyUI URL", loc.comfyUrl)),
        h("div.grid.cols-2", field("ComfyUI folder", loc.comfyPath, "Robin starts ComfyUI from here, in the background, when you generate locally"), field("Stop ComfyUI", loc.comfyIdleMinutes, "Only a ComfyUI that Robin started. Starting again takes about 20 s.")),
        h("div.grid.cols-2", field("Local brain", loc.brain, "Text, research and the Agent when no Claude key is connected"), field("Set up the brain by itself", loc.autoBrain, "With ComfyUI on this PC, Robin installs Ollama and the brain model (qwen3:8b, about 5 GB) in the background")),
        h("div.row", { style: { gap: "10px" } }, brainLine, brainBtn),
        field("ComfyUI workflow (API format)", loc.comfyWorkflow),
        field("ffmpeg path", loc.ffmpegPath, S.ffmpeg ? "✓ found" : "not found - needed to stitch clips"),
      ),
      h("h2", { style: { marginTop: "24px" } }, "Defaults"),
      h(
        "div.card.stack",
        h("div.grid.cols-3", field("Brain (agent + scripts)", defs.llm), field("Claude effort", defs.effort, "higher = smarter, slower"), field("Vision / video analysis", defs.vision), field("Image model", defs.image), field("Image edit model", defs.edit), field("Video model", defs.video), field("Voice model", defs.tts), field("Voice", defs.voice), field("Lip-sync model", defs.lipsync)),
        h("div.row", h("button.btn.sm", { onclick: (e) => busy(e.currentTarget, async () => { const { voices } = await api("/api/voices"); voiceList.replaceChildren(...voices.map((v) => h("span.chip", { title: JSON.stringify(v.labels || {}), onclick: () => (defs.voice.value = v.id) }, v.name))); }) }, "Load my ElevenLabs voices"), h("span.small.muted", "OpenAI voices: alloy, ash, ballad, coral, echo, fable, nova, onyx, sage, shimmer")),
        voiceList,
      ),
      h("div.row.end", { style: { marginTop: "18px" } }, h("button.btn.primary", { onclick: saveAll }, "💾 Save settings")),
    ),
  );
}

// ============================================================ global actions from media cards
export function installActions() {
  ACTIONS.animate = (m) => { handoff.set("studio", { mode: "video", image: m, prompt: "" }); go("studio"); };
  ACTIONS.edit = (m) => { handoff.set("editor", { image: m }); go("editor"); };
  ACTIONS.product = (m, actor) => { handoff.set("product", { product: m || null, actor: actor || null }); go("product"); };
  ACTIONS.talk = (m) => { handoff.set("talking", { actor: m }); go("talking"); };
  ACTIONS.chat = (m) => { handoff.set("agent", { text: "", media: m, hold: true }); go("agent"); };
  ACTIONS.actor = async (m, after) => {
    const r0 = await dialog({ title: "Save as actor", ok: "Save actor", fields: [
      { name: "name", label: "Name", value: "Actor " + (S.actors.length + 1), required: true },
      { name: "description", label: "Short description (optional)", value: m.prompt?.slice(0, 80) || "", placeholder: "e.g. 25, friendly, gym clothes" },
    ] });
    if (!r0?.name) return;
    const { name, description } = r0;
    const r = await api("/api/actors", { body: { name, mediaId: m.id, description } });
    S.actors = r.actors;
    toast(`Saved ${name} to your actors`, "ok");
    after?.();
  };
}
