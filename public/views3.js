// Robin.ai - formats, carousels, video tools, actor blasts, ad finder, canvas flows.
import { S, brainBadge, api, h, toast, errLine, busy, handoff, go, track, pickMedia, uploadFile, mediaEl, mediaSlot, modelSelect, keyOk, chipGroup, aspectChips, field, mediaCard, jobInto, copyBtn, refreshState, icon, lightbox } from "./core.js";
import { page, resultsPanel } from "./views.js";
import { renderReport } from "./views2.js";
import { VIDEO_FORMATS, CAROUSEL_FORMATS } from "./formats.js";

const post = (url, body) => api(url, { body });
const loadInto = (res, query) => api(`/api/media?${query}&limit=24`).then(({ media }) => media.length && res.grid.replaceChildren(...media.map((m) => mediaCard(m))));
const needKey = (p, label) => (keyOk(p) ? null : h("div.badge.accent", { style: { alignSelf: "flex-start", width: "fit-content", display: "inline-block", marginBottom: "10px" } }, `Needs a ${label} key in Settings`));
const actorChips = (slot) =>
  S.actors.length ? h("div.chips", S.actors.map((a) => h("span.chip", { onclick: async () => slot.set((await api(`/api/media?limit=500`)).media.find((m) => m.id === a.mediaId)) }, a.name))) : null;

// ---------------------------------------------------------------- ad formats
export function formats(root) {
  const card = (f, onUse) => h("div.card.stack.format-card", { style: { gap: "8px" } }, h("b", f.name), h("div.small.muted", { style: { flex: 1 } }, f.blurb), h("button.btn.sm", { style: { alignSelf: "flex-start" }, onclick: onUse }, "Use", icon("arrow", 14)));
  root.append(
    page(
      "Ad Formats",
      "Pick a format and Robin plans and produces it for your active brand. Every one can be edited before anything is generated.",
      h("h2", "Video ads"),
      h("div.grid.cols-3", ...VIDEO_FORMATS.map((f) => card(f, () => (handoff.set("agent", { text: f.brief, hold: true }), go("agent"))))),
      h("h2", { style: { marginTop: "28px" } }, "Carousels for Instagram & TikTok"),
      h("div.grid.cols-3", ...CAROUSEL_FORMATS.map((f) => card(f, () => (handoff.set("carousel", { style: f.style }), go("carousel"))))),
    ),
  );
}

// ---------------------------------------------------------------- carousels
export function carousel(root) {
  const pre = handoff.take("carousel") || {};
  const res = resultsPanel("Slides");
  const topic = h("textarea", { placeholder: "e.g. 5 mistakes people make with retinol (and what to do instead)" });
  const styles = Object.entries(S.carouselStyles || {});
  const style = chipGroup(styles, pre.style || "photo");
  const slides = chipGroup([5, 6, 7, 8, 10].map((n) => [n, `${n}`]), 6);
  const imageModel = modelSelect("image", "");
  const captionBox = h("div.stack", { style: { display: "none" } });
  const left = h(
    "div.card.stack",
    brainBadge(),
    field("Topic", topic, "blank = use your brand"),
    field("Look", style),
    field("Slides", slides),
    field("Background photos", imageModel, "photo look only"),
    h("div.small.muted", "Slides are 1080×1350 (4:5). Text-only looks are drawn on your PC for free; the photo look generates one image per slide."),
    h("button.btn.primary.block", {
      onclick: async (e) => {
        if (!S.ffmpeg) return toast("Carousels need ffmpeg (winget install Gyan.FFmpeg)");
        const { job } = await busy(e.currentTarget, () => post("/api/carousel", { topic: topic.value, style: style.value, slides: slides.value, imageModel: imageModel.value || undefined }));
        jobInto(res.grid, job, {
          count: slides.value,
          onDone: (j) => {
            if (!j.result?.caption) return;
            captionBox.style.display = "";
            captionBox.replaceChildren(h("h3", { style: { margin: 0 } }, j.result.title || "Caption"), h("div.prompt-box", j.result.caption), h("div.row", copyBtn(j.result.caption, "Copy caption")));
          },
        });
      },
    }, "Make carousel"),
    captionBox,
  );
  root.append(page("Carousels", "A topic in, a ready-to-post carousel out: a hook slide, one idea per slide, a closing call to action and the caption.", h("div.split", left, res.el)));
  loadInto(res, "source=carousel");
}

// ---------------------------------------------------------------- video tools
export function videoTools(root) {
  const res = resultsPanel("Results");
  const tool = chipGroup([["extend", "Extend"], ["merge", "Merge"], ["bg", "Remove background"]], "extend");
  const box = h("div.stack");
  const render = () => {
    if (tool.value === "extend") {
      const v = mediaSlot({ label: "Video to continue", kind: "video" });
      const prompt = h("textarea", { placeholder: "What happens next? e.g. she holds the bottle up to the camera and smiles", style: { minHeight: "80px" } });
      const model = modelSelect("video", "", (m) => m.i2v);
      const dur = chipGroup([[5, "5s"], [8, "8s"], [10, "10s"], [15, "15s"]], 8);
      const aspect = aspectChips("9:16", ["9:16", "1:1", "16:9"]);
      box.replaceChildren(field("Video", v), field("Continuation", prompt), field("Model", model, "image-to-video"), field("Extra length", dur), field("Format", aspect), h("div.small.muted", "Robin takes the last frame, animates what comes next, and joins the two parts into one video."),
        h("button.btn.primary.block", { onclick: async (e) => { if (!v.value) return toast("Add a video"); const { job } = await busy(e.currentTarget, () => post("/api/video/extend", { videoId: v.value.id, prompt: prompt.value, model: model.value || undefined, duration: dur.value, aspect: aspect.value })); jobInto(res.grid, job, { count: 2 }); } }, "Extend video"));
    } else if (tool.value === "merge") {
      const picked = [];
      const list = h("div.row", { style: { gap: "8px" } });
      const aspect = aspectChips("9:16", ["9:16", "1:1", "4:5", "16:9"]);
      const draw = () => list.replaceChildren(...picked.map((m, i) => h("div.att", { style: { width: "72px", height: "96px" } }, mediaEl(m), h("button", { onclick: () => (picked.splice(i, 1), draw()) }, "✕"))), h("div.slot", { style: { width: "72px", minHeight: "96px" }, onclick: async () => { const m = await pickMedia({ kind: "any", title: "Add a clip" }); if (m && m.kind !== "audio") picked.push(m), draw(); } }, "+"));
      draw();
      box.replaceChildren(field("Clips, in order", list), field("Format", aspect),
        h("button.btn.primary.block", { onclick: async (e) => { if (picked.length < 2) return toast("Add at least two clips"); const { job } = await busy(e.currentTarget, () => post("/api/video/merge", { mediaIds: picked.map((m) => m.id), aspect: aspect.value })); jobInto(res.grid, job); } }, "Merge clips"),
        h("div.small.muted", "Need trims, text or music? Use the Editor."));
    } else {
      const v = mediaSlot({ label: "Video", kind: "video" });
      const model = h("input", { type: "text", value: "fal:fal-ai/ben/v2/video" });
      box.replaceChildren(needKey("fal", "fal.ai"), field("Video", v), field("Model", model, "any fal video matting model"),
        h("button.btn.primary.block", { onclick: async (e) => { if (!v.value) return toast("Add a video"); const { job } = await busy(e.currentTarget, () => post("/api/video/remove-bg", { videoId: v.value.id, model: model.value })); jobInto(res.grid, job); } }, "Remove background"));
    }
  };
  tool.el.addEventListener("click", render);
  render();
  root.append(page("Video Tools", "Make a clip longer, join clips into one, or cut the person out of the background.", h("div.split", h("div.card.stack", field("Tool", tool), box), res.el)));
  loadInto(res, "source=extend");
}

// ---------------------------------------------------------------- actor blasts
export function blasts(root) {
  const res = resultsPanel("Castings");
  const mode = chipGroup([["ugc", "Cast many actors"], ["scene", "One actor, many scenes"], ["clone", "Clone a photo"]], "ugc");
  const box = h("div.stack");
  const count = () => chipGroup([3, 5, 8, 10].map((n) => [n, `${n}`]), 5);
  const render = () => {
    if (mode.value === "ugc") {
      const picks = {};
      const traitEls = Object.entries(S.traits || {}).map(([k, opts]) => {
        const g = chipGroup(opts, [], { multi: true, onChange: (v) => (picks[k] = [...v]) });
        return field(k, g, "pick any - blank = mix");
      });
      const req = h("input", { type: "text", placeholder: "extra: holding a coffee, wearing a hoodie, freckles…" });
      const n = count();
      const aspect = aspectChips("9:16", ["9:16", "1:1", "4:5"]);
      const model = modelSelect("image", "");
      box.replaceChildren(...traitEls, field("Requirements", req), field("How many", n), field("Format", aspect), field("Model", model),
        h("button.btn.primary.block", { onclick: async (e) => { const { job } = await busy(e.currentTarget, () => post("/api/actors/blast", { traits: picks, requirements: req.value, count: n.value, aspect: aspect.value, model: model.value || undefined })); jobInto(res.grid, job, { count: n.value }); } }, "Cast actors"),
        h("div.small.muted", "Each actor mixes your picked traits differently. Press ☺ Actor on the ones you like to save them."));
    } else if (mode.value === "scene") {
      const actor = mediaSlot({ label: "Actor photo" });
      const product = mediaSlot({ label: "Product (optional)" });
      const scenes = chipGroup(S.blastScenes || [], [], { multi: true });
      const n = count();
      const aspect = aspectChips("9:16", ["9:16", "1:1", "4:5"]);
      box.replaceChildren(h("div.grid.cols-2", field("Actor", actor), field("Product", product)), actorChips(actor), field("Scenes", scenes, "blank = Robin picks"), field("How many (if auto)", n), field("Format", aspect),
        h("button.btn.primary.block", { onclick: async (e) => { if (!actor.value) return toast("Add an actor"); const list = [...(scenes.value || [])]; const { job } = await busy(e.currentTarget, () => post("/api/actors/scene-blast", { actorId: actor.value.id, productId: product.value?.id, scenes: list, count: n.value, aspect: aspect.value })); jobInto(res.grid, job, { count: list.length || n.value }); } }, "Make scenes"));
    } else {
      const ref = mediaSlot({ label: "Photo to clone" });
      const actor = mediaSlot({ label: "Your actor (optional)" });
      const product = mediaSlot({ label: "Your product (optional)" });
      const changes = h("input", { type: "text", placeholder: "optional changes: make it night time…" });
      box.replaceChildren(field("Reference", ref), h("div.grid.cols-2", field("Actor", actor), field("Product", product)), actorChips(actor), field("Changes", changes), h("div.small.muted", "Same setting, pose, framing and light - with a new or chosen person, and your product swapped in."),
        h("button.btn.primary.block", { onclick: async (e) => { if (!ref.value) return toast("Add a photo"); const { job } = await busy(e.currentTarget, () => post("/api/lookalike", { mediaId: ref.value.id, actorId: actor.value?.id, productId: product.value?.id, changes: changes.value })); jobInto(res.grid, job); } }, "Clone photo"));
    }
  };
  mode.el.addEventListener("click", render);
  render();
  root.append(page("Actor Blasts", "Make lots of creator images at once: cast a batch from traits, put one actor in many places, or clone any photo with your own people and product.", h("div.split", h("div.card.stack", needKey("google", "Google (or other image)"), field("Mode", mode), box), res.el)));
  loadInto(res, "source=scene-blast");
}

// ---------------------------------------------------------------- ad finder
export function adFinder(root) {
  const out = h("div.stack");
  const q = h("input", { type: "text", placeholder: "keyword or brand, e.g. collagen powder, AG1, sleep gummies" });
  const platform = chipGroup(["Meta", "TikTok", "Instagram", "YouTube"], "Meta");
  const country = h("input", { type: "text", value: "US", style: { maxWidth: "120px" } });
  const media = chipGroup([["all", "All"], ["video", "Video"], ["image", "Image"]], "all");
  const history = h("div.stack", { style: { gap: "6px" } });
  const loadHistory = async () => {
    const { items } = await api("/api/research?type=ads");
    history.replaceChildren(...(items.length ? items.slice(0, 12).map((r) => h("div.row.between", { style: { padding: "8px 12px", background: "var(--panel2)", borderRadius: "12px", cursor: "pointer" }, onclick: () => out.replaceChildren(renderReport(r)) }, h("span.small", `${r.query?.query || "Search"} · ${r.query?.platform || ""}`), h("span.small.muted", new Date(r.createdAt).toLocaleDateString()))) : [h("div.small.muted", "No searches yet.")]));
  };
  const run = async (e) => {
    if (!q.value.trim()) return toast("Type a keyword or brand");
    const { job } = await busy(e.currentTarget, () => post("/api/research/ads", { query: q.value, platform: platform.value, country: country.value, media: media.value }));
    out.replaceChildren(h("div.card", h("div.spin"), h("div.small.muted", "Searching ad libraries and the web…")));
    track(job, (j) => {
      if (j.status === "done") out.replaceChildren(renderReport(j.result)), loadHistory();
      else if (j.status === "failed") out.replaceChildren(h("div.card", errLine(j.error)));
    });
  };
  root.append(
    page(
      "Ad Finder",
      "See which ads are running right now for any keyword or brand, why they work, and ideas to make your own.",
      h("div.split",
        h("div.stack", h("div.card.stack", brainBadge(), field("Search", q), field("Platform", platform), h("div.row", field("Country", country), field("Media", media)), h("button.btn.primary.block", { onclick: run }, icon("search", 16), "Find ads")), h("div.card.stack", h("h3", { style: { margin: 0 } }, "Past searches"), history)),
        out,
      ),
    ),
  );
  loadHistory();
}

// ---------------------------------------------------------------- canvas flows
const NODE_ICON = { media: "library", prompt: "scripts", text: "agent", image: "studio", edit: "editor", video: "video", voice: "sound", lipsync: "talking" };
const NODE_W = 260;
const SVG = "http://www.w3.org/2000/svg";
export async function canvas(root) {
  await refreshState();
  let flow = { name: "Untitled flow", nodes: [], edges: [] };
  let results = {};
  let selected = null;
  let mediaCache = (await api("/api/media?limit=2000")).media;
  const byId = (id) => mediaCache.find((m) => m.id === id);

  // The board is a window onto an endless stage: drag empty space to move around, scroll to zoom.
  const view = { x: 40, y: 40, z: 1 };
  const board = h("div.canvas-board", { tabindex: "0" });
  const stage = h("div.canvas-stage");
  const wires = document.createElementNS(SVG, "svg");
  wires.classList.add("canvas-wires");
  const layer = h("div.canvas-layer");
  stage.append(wires, layer);
  const empty = h("div.canvas-empty",
    h("div", { style: { fontFamily: "var(--serif)", fontSize: "26px" } }, "Start a flow"),
    h("div.small.muted", "Describe it above and let Robin build it, or add nodes from the toolbar. Paste an image (Ctrl+V) or drop files here to add them. To connect, drag from a node's right dot and let go anywhere on the next node - one node can take many inputs."));
  const zoomLabel = h("button.canvas-zoom-pct", { title: "Back to 100%", onclick: () => zoomTo(1) }, "100%");
  const controls = h("div.canvas-zoom",
    h("button", { title: "Zoom out", onclick: () => zoomTo(view.z / 1.2) }, "−"),
    zoomLabel,
    h("button", { title: "Zoom in", onclick: () => zoomTo(view.z * 1.2) }, "+"),
    h("button", { title: "Show every node", onclick: () => fit() }, "Fit"));
  const help = h("div.canvas-help", "Drag empty space to move · scroll to zoom · Delete removes the selected node");
  board.append(stage, empty, controls, help);

  const applyView = () => {
    stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
    const g = 22 * view.z;
    board.style.backgroundSize = `${g}px ${g}px, auto`;
    board.style.backgroundPosition = `${view.x}px ${view.y}px, 0 0`;
    zoomLabel.textContent = `${Math.round(view.z * 100)}%`;
  };
  // screen point -> stage point
  const toStage = (cx, cy) => { const r = board.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z }; };
  const zoomTo = (z, cx, cy) => {
    const r = board.getBoundingClientRect();
    const mx = cx === undefined ? r.width / 2 : cx - r.left;
    const my = cy === undefined ? r.height / 2 : cy - r.top;
    const nz = Math.min(2, Math.max(0.25, z));
    view.x = mx - ((mx - view.x) * nz) / view.z;
    view.y = my - ((my - view.y) * nz) / view.z;
    view.z = nz;
    applyView();
  };
  const fit = () => {
    const els = [...layer.querySelectorAll(".node")];
    if (!els.length) return ((view.x = 40), (view.y = 40), (view.z = 1), applyView());
    const x0 = Math.min(...els.map((e) => e.offsetLeft)), y0 = Math.min(...els.map((e) => e.offsetTop));
    const x1 = Math.max(...els.map((e) => e.offsetLeft + e.offsetWidth)), y1 = Math.max(...els.map((e) => e.offsetTop + e.offsetHeight));
    const r = board.getBoundingClientRect();
    const z = Math.min(1, Math.max(0.25, Math.min((r.width - 80) / (x1 - x0 || 1), (r.height - 80) / (y1 - y0 || 1))));
    view.z = z;
    view.x = (r.width - (x1 - x0) * z) / 2 - x0 * z;
    view.y = (r.height - (y1 - y0) * z) / 2 - y0 * z;
    applyView();
  };
  board.addEventListener("wheel", (e) => {
    if (e.target.closest("textarea, .rsel-menu, .node-body select") && !e.ctrlKey) return; // let long text boxes scroll
    e.preventDefault();
    zoomTo(view.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY);
  }, { passive: false });

  // panning: drag empty space, middle mouse anywhere, or hold Space and drag
  let space = false;
  const onKey = (e) => {
    if (!board.isConnected) return (document.removeEventListener("keydown", onKey), document.removeEventListener("keyup", onKey));
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
    if (e.code === "Space" && !typing) { if (e.type === "keydown" && board.matches(":hover")) e.preventDefault(); space = e.type === "keydown"; board.classList.toggle("space", space); }
    if (e.type === "keydown" && !typing && (e.key === "Delete" || e.key === "Backspace") && selected && board.matches(":hover, :focus-within, :focus")) {
      e.preventDefault();
      removeNode(selected);
    }
  };
  document.addEventListener("keydown", onKey);
  document.addEventListener("keyup", onKey);
  board.addEventListener("pointerdown", (e) => {
    const onEmpty = !e.target.closest(".node, .canvas-zoom, .canvas-wires path");
    if (!(e.button === 1 || (e.button === 0 && (onEmpty || space)))) return;
    e.preventDefault();
    if (onEmpty && e.button === 0 && selected) select(null);
    board.focus({ preventScroll: true });
    const sx = e.clientX - view.x, sy = e.clientY - view.y;
    board.setPointerCapture(e.pointerId);
    board.classList.add("panning");
    const move = (ev) => ((view.x = ev.clientX - sx), (view.y = ev.clientY - sy), applyView());
    const up = () => (board.removeEventListener("pointermove", move), board.removeEventListener("pointerup", up), board.removeEventListener("pointercancel", up), board.classList.remove("panning"));
    board.addEventListener("pointermove", move);
    board.addEventListener("pointerup", up);
    board.addEventListener("pointercancel", up);
  });

  const nameIn = h("input.canvas-name", { type: "text", value: flow.name });
  nameIn.onchange = () => (flow.name = nameIn.value);
  const flowSel = h("select", { style: { maxWidth: "200px" } });
  const status = h("span.small.muted");

  const fillFlowSel = () => flowSel.replaceChildren(h("option", { value: "" }, "Open a flow…"), ...(S.canvases || []).map((c) => h("option", { value: c.id, selected: c.id === flow.id }, c.name)));
  const open = (f) => {
    flow = f;
    nameIn.value = flow.name;
    results = { ...(flow.results || {}) };
    selected = null;
    draw();
    if (flow.view) ((view.x = flow.view.x), (view.y = flow.view.y), (view.z = flow.view.z || 1), applyView());
    else requestAnimationFrame(fit);
  };
  flowSel.onchange = async () => flowSel.value && open((await api(`/api/canvases/${flowSel.value}`)).canvas);

  // A change to a node makes its result (and everything after it) out of date: ▶ will make those again.
  const downstream = (id, seen = new Set()) => { for (const e of flow.edges) if (e.from === id && !seen.has(e.to)) seen.add(e.to), downstream(e.to, seen); return seen; };
  const touch = (id) => [id, ...downstream(id)].forEach((x) => results[x] && (results[x].stale = true));

  const ROLES = { ref: "Reference", product: "Product", person: "Person", style: "Style", scene: "Scene / background" };
  const ROLE_TIPS = { ref: "Robin works out what this picture is", product: "Robin keeps the product as it is: shape, label, logo, colours", person: "Robin keeps this person's face and look", style: "Robin copies the lighting, colours and mood, not the content", scene: "Robin uses this as the place / background", main: "This is the image that gets edited" };
  const takesInputs = (type) => !["media", "prompt"].includes(type);
  const inputsPanel = (n) => {
    const ins = flow.edges.filter((e) => e.to === n.id);
    const roleable = ["image", "edit", "text"].includes(n.type);
    if (!ins.length) {
      if (n.type === "image" || n.type === "edit") return h("div.node-hint", "Drag images (product, person, style) and prompts into the left dot. You can connect as many as you like.");
      return null;
    }
    return h("div.node-ins",
      h("div.node-ins-h", `Inputs (${ins.length})`),
      ...ins.map((e) => {
        const src = flow.nodes.find((x) => x.id === e.from);
        if (!src) return null;
        const isMedia = S.nodeTypes?.[src.type]?.out === "media";
        const mid = src.type === "media" ? src.data?.mediaId : results[src.id]?.media?.[0];
        const m = mid && byId(mid);
        const row = h("div.node-in",
          m && m.kind === "image" ? h("span.node-in-thumb", mediaEl(m)) : h("span.ico-wrap.sm", icon(NODE_ICON[src.type] || "flows", 12)),
          h("span.node-in-name", S.nodeTypes?.[src.type]?.label || src.type));
        if (isMedia && roleable) {
          const opts = n.type === "edit" ? { main: "Edit this", ...ROLES } : ROLES;
          const sel = h("select", { title: "What this image is" }, Object.entries(opts).map(([v, l]) => h("option", { value: v, selected: (e.role || "ref") === v }, l)));
          sel.title = ROLE_TIPS[e.role || "ref"];
          sel.onchange = () => ((e.role = sel.value), (sel.title = ROLE_TIPS[sel.value]), touch(n.id));
          sel.onpointerdown = (ev) => ev.stopPropagation();
          row.append(sel);
        } else row.append(h("span.node-in-kind", isMedia ? "file" : "text"));
        row.append(h("button.node-x", { title: "Disconnect", onclick: (ev) => { ev.stopPropagation(); flow.edges = flow.edges.filter((x) => x !== e); touch(n.id); draw(); } }, "✕"));
        return row;
      }),
    );
  };

  const newId = () => { let id; do id = `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; while (flow.nodes.some((x) => x.id === id)); return id; };
  const modelFor = (type) => ({ image: "image", edit: "image", video: "video", voice: "tts", lipsync: "lipsync", text: "llm" })[type];
  const stop = (el) => ((el.onpointerdown = (e) => e.stopPropagation()), el);
  const nodeBody = (n) => {
    const d = (n.data ||= {});
    const parts = [];
    const ta = (key, ph, rows = 3) => {
      const el = h("textarea", { placeholder: ph, rows, style: { minHeight: `${rows * 20}px`, fontSize: "12px" } }, d[key] || "");
      el.oninput = () => ((d[key] = el.value), touch(n.id));
      return stop(el);
    };
    if (n.type === "media") {
      const m = d.mediaId && byId(d.mediaId);
      parts.push(h("div.slot", { style: { minHeight: "90px" }, onclick: async () => { const p = await pickMedia({ kind: "any" }); if (p) { d.mediaId = p.id; mediaCache.unshift(p); touch(n.id); draw(); } } }, m ? mediaEl(m) : "Click to add a file, or paste an image (Ctrl+V)"));
    } else if (n.type === "prompt") parts.push(ta("prompt", "Text that feeds the next nodes", 4));
    else if (n.type === "text") parts.push(ta("prompt", "What should the AI write? (connected text and images are included)", 3));
    else if (n.type === "lipsync") parts.push(h("div.small.muted", "Connect an actor image and a Voice node."));
    else if (n.type === "voice") parts.push(h("div.small.muted", "Speaks the connected text."), ta("prompt", "or type the line here", 2));
    else parts.push(ta("prompt", n.type === "edit" ? "What to change in the connected image" : "Prompt (connected text is added)", 3));
    const mk = modelFor(n.type);
    if (mk && S.models[mk]) {
      const sel = stop(modelSelect(mk, d.model || ""));
      sel.onchange = () => ((d.model = sel.value), touch(n.id));
      sel.style.fontSize = "12px";
      parts.push(sel);
    }
    if (n.type === "image" || n.type === "video") {
      const a = stop(h("select", { style: { fontSize: "12px" } }, ["9:16", "1:1", "4:5", "16:9"].map((x) => h("option", { selected: (d.aspect || "9:16") === x }, x))));
      a.onchange = () => ((d.aspect = a.value), touch(n.id));
      const extra = stop(n.type === "image" ? h("select", { style: { fontSize: "12px" } }, [1, 2, 4].map((x) => h("option", { value: x, selected: Number(d.count || 1) === x }, `${x} image${x > 1 ? "s" : ""}`))) : h("select", { style: { fontSize: "12px" } }, [5, 8, 10].map((x) => h("option", { value: x, selected: Number(d.duration || 8) === x }, `${x}s`))));
      extra.onchange = () => ((n.type === "image" ? (d.count = Number(extra.value)) : (d.duration = Number(extra.value))), touch(n.id));
      parts.push(h("div.row", { style: { flexWrap: "nowrap", gap: "6px" } }, a, extra));
      if (n.type === "video") {
        const fr = stop(h("input", { type: "checkbox", checked: !!d.frames }));
        fr.onchange = () => ((d.frames = fr.checked), touch(n.id));
        parts.push(h("label.toggle.small", fr, "2nd image = end frame"));
      }
    }
    const panel = takesInputs(n.type) && inputsPanel(n);
    if (panel) parts.unshift(panel);
    const r = results[n.id];
    if (r && n.type !== "media" && n.type !== "prompt") {
      if (r.status === "failed") parts.push(errLine(r.error, "div.node-err"));
      if (r.status === "running") parts.push(h("div.node-run", h("span.spin-sm"), "Working on it…"));
      if (r.stale && r.status === "done") parts.push(h("div.node-hint", "Changed since this was made - press ▶ to make it again."));
      if (r.text) parts.push(stop(h("div.prompt-box.small", { style: { maxHeight: "130px", overflow: "auto" } }, r.text)));
      const ms = (r.media || []).map((id) => byId(id)).filter(Boolean);
      if (ms.length) parts.push(h(`div.canvas-results${ms.length > 1 ? ".many" : ""}${r.stale ? ".stale" : ""}`, ...ms.map((m) => h("div.canvas-thumb", { title: "Open", onclick: () => lightbox(m) }, mediaEl(m)))));
    }
    return parts;
  };

  const path = (x1, y1, x2, y2) => { const k = Math.max(40, Math.min(140, Math.abs(x2 - x1) / 2)); return `M${x1},${y1} C${x1 + k},${y1} ${x2 - k},${y2} ${x2},${y2}`; };
  const drawWires = () => {
    const els = flow.edges.map((e) => {
      const a = layer.querySelector(`[data-id="${e.from}"]`);
      const b = layer.querySelector(`[data-id="${e.to}"]`);
      if (!a || !b) return null;
      const d = path(a.offsetLeft + a.offsetWidth, a.offsetTop + 26, b.offsetLeft, b.offsetTop + 26);
      const g = document.createElementNS(SVG, "g");
      const hit = document.createElementNS(SVG, "path");
      hit.classList.add("hit");
      const line = document.createElementNS(SVG, "path");
      line.classList.add("line");
      hit.setAttribute("d", d);
      line.setAttribute("d", d);
      g.append(hit, line, Object.assign(document.createElementNS(SVG, "title"), { textContent: "Click to disconnect" }));
      g.addEventListener("click", () => { flow.edges = flow.edges.filter((x) => x !== e); touch(e.to); draw(); });
      return g;
    });
    wires.replaceChildren(...els.filter(Boolean), ...(liveWire ? [liveWire] : []));
    empty.style.display = flow.nodes.length ? "none" : "";
  };

  const select = (id) => {
    selected = id;
    layer.querySelectorAll(".node").forEach((el) => el.classList.toggle("selected", el.dataset.id === id));
  };
  const removeNode = (id) => {
    flow.nodes = flow.nodes.filter((x) => x.id !== id);
    flow.edges = flow.edges.filter((x) => x.from !== id && x.to !== id);
    delete results[id];
    if (selected === id) selected = null;
    draw();
  };

  const draw = () => {
    layer.replaceChildren(
      ...flow.nodes.map((n) => {
        const meta = S.nodeTypes?.[n.type] || { label: n.type };
        const r = results[n.id];
        const head = h("div.node-head", h("span.ico-wrap.sm", icon(NODE_ICON[n.type] || "flows", 14)), h("b", meta.label), h("span", { style: { flex: 1 } }),
          ["media", "prompt"].includes(n.type) ? null : h("button.node-x", { title: "Run this node (finished nodes before it are reused)", onclick: (e) => (e.stopPropagation(), run(n.id)) }, "▶"),
          h("button.node-x", { title: "Delete (or select and press Delete)", onclick: (e) => (e.stopPropagation(), removeNode(n.id)) }, "✕"));
        const inPort = takesInputs(n.type) ? h("div.port.in", { title: "Input - drag from here to a node that feeds this one", onpointerdown: (e) => startLink(e, n.id, "in") }) : null;
        const outPort = h("div.port.out", { title: "Drag onto another node to connect", onpointerdown: (e) => startLink(e, n.id, "out") });
        const el = h("div.node", { "data-id": n.id, class: `${r?.status || ""}${selected === n.id ? " selected" : ""}`, style: { left: `${n.x}px`, top: `${n.y}px`, width: `${NODE_W}px` } }, inPort, outPort, head, h("div.node-body", ...nodeBody(n)));
        el.addEventListener("pointerdown", () => select(n.id));
        head.onpointerdown = (e) => {
          if (e.target.closest("button") || e.button) return;
          e.preventDefault();
          select(n.id);
          const sx = e.clientX, sy = e.clientY, ox = n.x, oy = n.y;
          head.setPointerCapture(e.pointerId);
          head.onpointermove = (ev) => {
            n.x = Math.round((ox + (ev.clientX - sx) / view.z) / 10) * 10;
            n.y = Math.round((oy + (ev.clientY - sy) / view.z) / 10) * 10;
            el.style.left = `${n.x}px`;
            el.style.top = `${n.y}px`;
            drawWires();
          };
          head.onpointerup = () => (head.onpointermove = null);
        };
        return el;
      }),
    );
    drawWires();
    requestAnimationFrame(drawWires); // again once pictures have their size
  };

  // ---- connecting nodes: drag from a dot and let go anywhere on the other node ----
  let liveWire = null;
  const upstream = (id, seen = new Set()) => { for (const e of flow.edges) if (e.to === id && !seen.has(e.from)) seen.add(e.from), upstream(e.from, seen); return seen; };
  const connect = (from, to) => {
    if (!from || !to || from === to) return;
    const target = flow.nodes.find((x) => x.id === to);
    if (!takesInputs(target?.type)) return toast(`${S.nodeTypes?.[target?.type]?.label || "That node"} doesn't take inputs - connect it the other way round.`);
    if (flow.edges.some((e) => e.from === from && e.to === to)) return;
    if (upstream(from).has(to)) return toast("That would make a loop.");
    flow.edges.push({ from, to });
    touch(to);
    draw();
  };
  const startLink = (e, id, dir) => {
    if (e.button) return;
    e.preventDefault();
    e.stopPropagation();
    window.getSelection()?.removeAllRanges();
    document.activeElement?.blur?.();
    const fromEl = layer.querySelector(`[data-id="${id}"]`);
    const ax = dir === "out" ? fromEl.offsetLeft + fromEl.offsetWidth : fromEl.offsetLeft;
    const ay = fromEl.offsetTop + 26;
    liveWire = document.createElementNS(SVG, "path");
    liveWire.classList.add("live");
    wires.append(liveWire);
    board.classList.add("linking");
    let hover = null;
    let last = e;
    const nodeAt = (ev) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.(".node");
      return el && el.dataset.id !== id && layer.contains(el) ? el : null;
    };
    const paint = (ev) => {
      const p = toStage(ev.clientX, ev.clientY);
      liveWire.setAttribute("d", dir === "out" ? path(ax, ay, p.x, p.y) : path(p.x, p.y, ax, ay));
    };
    // move the view when dragging near the board's edges
    const edge = setInterval(() => {
      const b = board.getBoundingClientRect();
      const dx = last.clientX > b.right - 30 ? -12 : last.clientX < b.left + 30 ? 12 : 0;
      const dy = last.clientY > b.bottom - 30 ? -12 : last.clientY < b.top + 30 ? 12 : 0;
      if (dx || dy) ((view.x += dx), (view.y += dy), applyView(), paint(last));
    }, 30);
    const move = (ev) => {
      last = ev;
      paint(ev);
      const t = nodeAt(ev);
      if (t !== hover) {
        hover?.classList.remove("link-target");
        hover = t;
        hover?.classList.add("link-target");
      }
    };
    const up = (ev) => {
      clearInterval(edge);
      if (ev?.type === "pointerup") {
        hover?.classList.remove("link-target");
        hover = nodeAt(ev); // where the mouse was let go decides
      }
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      board.classList.remove("linking");
      hover?.classList.remove("link-target");
      liveWire?.remove();
      liveWire = null;
      if (hover) dir === "out" ? connect(id, hover.dataset.id) : connect(hover.dataset.id, id);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    move(e);
  };

  // ---- paste / drop images onto the canvas ----
  let pointer = null; // last mouse position over the board, in stage coordinates
  board.addEventListener("pointermove", (e) => (pointer = { ...toStage(e.clientX, e.clientY), target: e.target }));
  board.addEventListener("pointerleave", () => (pointer = null));
  // where a new node goes: under the mouse, else in the middle of what you're looking at
  const spot = (i = 0) => {
    if (pointer) return { x: Math.round(pointer.x - NODE_W / 2) + i * 30, y: Math.round(pointer.y - 30) + i * 30 };
    // the first free place in rows from the top-left of what you're looking at
    const r = board.getBoundingClientRect();
    const tl = toStage(r.left + 30, r.top + 30);
    const boxes = [...layer.querySelectorAll(".node")].map((el) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }));
    const free = (x, y) => !boxes.some((b) => x < b.x + b.w + 30 && x + NODE_W + 30 > b.x && y < b.y + b.h + 30 && y + 240 > b.y);
    const cols = Math.max(1, Math.floor((r.width / view.z - 60) / (NODE_W + 50)));
    for (let k = 0; k < 60; k++) {
      const x = Math.round(tl.x + (k % cols) * (NODE_W + 50)), y = Math.round(tl.y + Math.floor(k / cols) * 300);
      if (free(x, y)) return { x, y };
    }
    return { x: Math.round(tl.x), y: Math.round(tl.y) };
  };
  const addFiles = async (files) => {
    files = files.filter((f) => /^(image|video|audio)\//.test(f.type));
    if (!files.length) return false;
    // an empty Media node under the mouse gets the first file
    const hoverId = pointer?.target?.closest?.(".node")?.dataset.id;
    let target = flow.nodes.find((n) => n.id === hoverId && n.type === "media" && !n.data?.mediaId);
    toast(files.length > 1 ? `Adding ${files.length} files…` : "Adding image…");
    let i = 0;
    for (const file of files) {
      const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/g, "");
      const named = file.name && file.name !== "image.png" ? file : new File([file], `pasted-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${ext}`, { type: file.type });
      let m;
      try {
        m = await uploadFile(named);
      } catch (e) {
        toast(e.message || "Upload failed", "bad");
        continue;
      }
      mediaCache.unshift(m);
      if (target) {
        (target.data ||= {}).mediaId = m.id;
        touch(target.id);
        target = null;
      } else flow.nodes.push({ id: newId(), type: "media", ...spot(i), data: { mediaId: m.id } });
      i++;
    }
    draw();
    if (i) toast(i > 1 ? `Added ${i} files` : "Image added", "ok");
    return true;
  };
  const onPaste = (e) => {
    if (!board.isConnected) return document.removeEventListener("paste", onPaste); // left the page
    const files = [...(e.clipboardData?.files || [])];
    if (!files.some((f) => f.type.startsWith("image/"))) return;
    // typing in a box: let a normal text paste through
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && e.clipboardData.types.includes("text/plain")) return;
    e.preventDefault();
    addFiles(files);
  };
  document.addEventListener("paste", onPaste);
  board.addEventListener("dragover", (e) => {
    if ([...(e.dataTransfer?.types || [])].includes("Files")) (e.preventDefault(), board.classList.add("dropping"));
  });
  board.addEventListener("dragleave", (e) => { if (!board.contains(e.relatedTarget)) board.classList.remove("dropping"); });
  board.addEventListener("drop", (e) => {
    board.classList.remove("dropping");
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    pointer = { ...toStage(e.clientX, e.clientY), target: e.target };
    addFiles(files);
  });

  const addNode = (type) => {
    const id = newId();
    pointer = null; // toolbar click: put it in view
    flow.nodes.push({ id, type, ...spot(), data: {} });
    draw();
    select(id);
  };
  const snapshot = () => ({ ...flow, name: nameIn.value || flow.name, results: Object.fromEntries(Object.entries(results).filter(([, r]) => r?.status === "done" && !r.stale)), view: { ...view } });
  const save = async (quiet) => {
    flow = (await post("/api/canvases", snapshot())).canvas;
    await refreshState();
    fillFlowSel();
    if (!quiet) toast("Flow saved", "ok");
  };
  let running = false;
  const run = async (onlyNodeId) => {
    if (!flow.nodes.length) return toast("Add some nodes first");
    if (running) return toast("The flow is already running");
    const cached = onlyNodeId ? Object.fromEntries(Object.entries(results).filter(([, r]) => r?.status === "done" && !r.stale)) : {};
    const { job } = await post("/api/canvases/run", { nodes: flow.nodes, edges: flow.edges, onlyNodeId, cached });
    running = true;
    status.textContent = "Running…";
    track(job, async (j) => {
      status.textContent = j.status === "running" ? j.message : j.status === "failed" ? "⚠ Failed - see the red node" : "Done";
      const nodes = j.result?.nodes;
      if (nodes) {
        const fresh = Object.values(nodes).flatMap((r) => r.media || []).filter((id) => !byId(id));
        if (fresh.length) mediaCache = (await api("/api/media?limit=2000")).media;
        results = { ...results, ...nodes };
        draw();
      }
      if (j.status !== "running") {
        running = false;
        if (flow.id && j.status === "done") save(true).catch(() => {}); // a saved flow keeps its new pictures
      }
    });
  };
  const describe = h("input", { type: "text", placeholder: "Describe the flow you want, e.g. product photo → 3 lifestyle shots → animate the best one with a voiceover" });
  const build = async (e) => {
    if (!describe.value.trim()) return toast("Describe the flow");
    const out = await busy(e.currentTarget, () => post("/api/canvases/build", { description: describe.value }));
    open({ name: out.name || "New flow", nodes: out.nodes, edges: out.edges });
  };
  describe.onkeydown = (e) => e.key === "Enter" && build({ currentTarget: e.target.nextSibling || e.target });

  const toolbar = h("div.canvas-toolbar",
    ...Object.entries(S.nodeTypes || {}).map(([k, v]) => h("button.btn.sm", { onclick: () => addNode(k), title: `Add ${v.label}` }, icon(NODE_ICON[k] || "plus", 14), v.label)),
  );
  fillFlowSel();
  root.append(
    page(
      "Flows",
      "Build reusable pipelines on a canvas: connect files, prompts, AI text, image, video, voice and lip-sync nodes, then run the whole thing or one node.",
      h("div.card.stack", { style: { gap: "10px" } },
        h("div.row", { style: { flexWrap: "nowrap" } }, describe, h("button.btn.primary", { onclick: build }, icon("agent", 16), "Build with Robin")),
        h("div.row.between", h("div.row", nameIn, flowSel, h("button.btn.sm.ghost", { onclick: () => open({ name: "Untitled flow", nodes: [], edges: [] }) }, "New")), h("div.row", status, h("button.btn", { onclick: () => save() }, "Save"), h("button.btn.primary", { onclick: () => run() }, "▶ Run flow"))),
        toolbar,
      ),
      board,
      h("div.row", { style: { marginTop: "10px" } }, h("span.small.muted", "Simple step-by-step recipes are still in "), h("a.small", { href: "#/flows", style: { color: "var(--accent2)" } }, "Recipes →")),
    ),
  );
  applyView();
  draw();
}
