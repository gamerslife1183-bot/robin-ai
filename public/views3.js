// Robin.ai - formats, carousels, video tools, actor blasts, ad finder, canvas flows.
import { S, api, h, toast, busy, handoff, go, track, pickMedia, uploadFile, mediaEl, mediaSlot, modelSelect, keyOk, chipGroup, aspectChips, field, mediaCard, jobInto, copyBtn, refreshState, icon, lightbox } from "./core.js";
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
    needKey("anthropic", "Claude"),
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
      else if (j.status === "failed") out.replaceChildren(h("div.card", h("div", { style: { color: "var(--bad)" } }, "⚠ " + j.error)));
    });
  };
  root.append(
    page(
      "Ad Finder",
      "See which ads are running right now for any keyword or brand, why they work, and ideas to make your own.",
      h("div.split",
        h("div.stack", h("div.card.stack", needKey("anthropic", "Claude"), field("Search", q), field("Platform", platform), h("div.row", field("Country", country), field("Media", media)), h("button.btn.primary.block", { onclick: run }, icon("search", 16), "Find ads")), h("div.card.stack", h("h3", { style: { margin: 0 } }, "Past searches"), history)),
        out,
      ),
    ),
  );
  loadHistory();
}

// ---------------------------------------------------------------- canvas flows
const NODE_ICON = { media: "library", prompt: "scripts", text: "agent", image: "studio", edit: "editor", video: "video", voice: "sound", lipsync: "talking" };
const NODE_W = 250;
export async function canvas(root) {
  await refreshState();
  let flow = { name: "Untitled flow", nodes: [], edges: [] };
  let results = {};
  let mediaCache = (await api("/api/media?limit=2000")).media;
  const byId = (id) => mediaCache.find((m) => m.id === id);
  const board = h("div.canvas-board");
  const wires = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  wires.classList.add("canvas-wires");
  const layer = h("div.canvas-layer");
  board.append(wires, layer);
  const nameIn = h("input.canvas-name", { type: "text", value: flow.name });
  nameIn.onchange = () => (flow.name = nameIn.value);
  const flowSel = h("select", { style: { maxWidth: "200px" } });
  const status = h("span.small.muted");

  const fillFlowSel = () => flowSel.replaceChildren(h("option", { value: "" }, "Open a flow…"), ...(S.canvases || []).map((c) => h("option", { value: c.id, selected: c.id === flow.id }, c.name)));
  flowSel.onchange = async () => {
    if (!flowSel.value) return;
    flow = (await api(`/api/canvases/${flowSel.value}`)).canvas;
    nameIn.value = flow.name;
    results = {};
    draw();
  };

  const ROLES = { ref: "Reference", product: "Product", person: "Person", style: "Style", scene: "Scene / background" };
  const ROLE_TIPS = { ref: "Used as a general reference", product: "Robin keeps the product exactly as it is: shape, label, logo, colours", person: "Robin keeps this person's face and look", style: "Robin copies the lighting, colours and mood, not the content", scene: "Robin uses this as the place / background", main: "This is the image that gets edited" };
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
          sel.onchange = () => ((e.role = sel.value), (sel.title = ROLE_TIPS[sel.value]));
          sel.onpointerdown = (ev) => ev.stopPropagation();
          row.append(sel);
        } else row.append(h("span.node-in-kind", isMedia ? "file" : "text"));
        row.append(h("button.node-x", { title: "Disconnect", onclick: (ev) => { ev.stopPropagation(); flow.edges = flow.edges.filter((x) => x !== e); draw(); } }, "✕"));
        return row;
      }),
    );
  };

  const newId = () => { let id; do id = `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; while (flow.nodes.some((x) => x.id === id)); return id; };
  const modelFor = (type) => ({ image: "image", edit: "image", video: "video", voice: "tts", lipsync: "lipsync", text: "llm" })[type];
  const nodeBody = (n) => {
    const d = (n.data ||= {});
    const parts = [];
    const ta = (key, ph, rows = 3) => {
      const el = h("textarea", { placeholder: ph, rows, style: { minHeight: `${rows * 20}px`, fontSize: "12px" } }, d[key] || "");
      el.oninput = () => (d[key] = el.value);
      el.onpointerdown = (e) => e.stopPropagation();
      return el;
    };
    if (n.type === "media") {
      const m = d.mediaId && byId(d.mediaId);
      parts.push(h("div.slot", { style: { minHeight: "90px" }, onclick: async () => { const p = await pickMedia({ kind: "any" }); if (p) { d.mediaId = p.id; mediaCache.unshift(p); draw(); } } }, m ? mediaEl(m) : "Click to add a file, or paste an image (Ctrl+V)"));
    } else if (n.type === "prompt") parts.push(ta("prompt", "Text that feeds the next nodes", 4));
    else if (n.type === "text") parts.push(ta("prompt", "What should Claude write? (connected text and images are included)", 3));
    else if (n.type === "lipsync") parts.push(h("div.small.muted", "Connect an actor image and a Voice node."));
    else if (n.type === "voice") parts.push(h("div.small.muted", "Speaks the connected text."), ta("prompt", "or type the line here", 2));
    else parts.push(ta("prompt", n.type === "edit" ? "What to change in the connected image" : "Prompt (connected text is added)", 3));
    const mk = modelFor(n.type);
    if (mk && S.models[mk]) {
      const sel = modelSelect(mk, d.model || "");
      sel.onchange = () => (d.model = sel.value);
      sel.onpointerdown = (e) => e.stopPropagation();
      sel.style.fontSize = "12px";
      parts.push(sel);
    }
    if (n.type === "image" || n.type === "video") {
      const a = h("select", { style: { fontSize: "12px" } }, ["9:16", "1:1", "4:5", "16:9"].map((x) => h("option", { selected: (d.aspect || "9:16") === x }, x)));
      a.onchange = () => (d.aspect = a.value);
      a.onpointerdown = (e) => e.stopPropagation();
      const extra = n.type === "image" ? h("select", { style: { fontSize: "12px" } }, [1, 2, 4].map((x) => h("option", { value: x, selected: Number(d.count || 1) === x }, `${x} image${x > 1 ? "s" : ""}`))) : h("select", { style: { fontSize: "12px" } }, [5, 8, 10].map((x) => h("option", { value: x, selected: Number(d.duration || 8) === x }, `${x}s`)));
      extra.onchange = () => (n.type === "image" ? (d.count = Number(extra.value)) : (d.duration = Number(extra.value)));
      extra.onpointerdown = (e) => e.stopPropagation();
      parts.push(h("div.row", { style: { flexWrap: "nowrap", gap: "6px" } }, a, extra));
      if (n.type === "video") {
        const fr = h("input", { type: "checkbox", checked: !!d.frames });
        fr.onchange = () => (d.frames = fr.checked);
        parts.push(h("label.toggle.small", fr, "2nd image = end frame"));
      }
    }
    const panel = takesInputs(n.type) && inputsPanel(n);
    if (panel) parts.unshift(panel);
    const r = results[n.id];
    if (r) {
      if (r.status === "failed") parts.push(h("div.small", { style: { color: "var(--bad)" } }, "⚠ " + r.error));
      if (r.status === "running") parts.push(h("div.small.muted", "Running…"));
      if (r.text) parts.push(h("div.prompt-box.small", { style: { maxHeight: "110px", overflow: "auto" } }, r.text));
      if (r.media?.length) parts.push(h("div.row", { style: { gap: "6px" } }, ...r.media.map((id) => byId(id)).filter(Boolean).map((m) => h("div.canvas-thumb", { onclick: () => lightbox(m) }, mediaEl(m)))));
    }
    return parts;
  };

  const path = (x1, y1, x2, y2) => { const k = Math.max(40, Math.min(120, Math.abs(x2 - x1) / 2)); return `M${x1},${y1} C${x1 + k},${y1} ${x2 - k},${y2} ${x2},${y2}`; };
  const drawWires = () => {
    const els = flow.edges.map((e, i) => {
      const a = layer.querySelector(`[data-id="${e.from}"]`);
      const b = layer.querySelector(`[data-id="${e.to}"]`);
      if (!a || !b) return null;
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", path(a.offsetLeft + a.offsetWidth, a.offsetTop + 26, b.offsetLeft, b.offsetTop + 26));
      p.addEventListener("click", () => (flow.edges.splice(i, 1), draw()));
      p.append(Object.assign(document.createElementNS("http://www.w3.org/2000/svg", "title"), { textContent: "Click to remove" }));
      return p;
    });
    wires.replaceChildren(...els.filter(Boolean), ...(liveWire ? [liveWire] : []));
    const maxX = Math.max(900, ...flow.nodes.map((n) => n.x + NODE_W + 80));
    const maxY = Math.max(560, ...[...layer.children].map((el) => el.offsetTop + el.offsetHeight + 60));
    wires.setAttribute("width", maxX);
    wires.setAttribute("height", maxY);
    layer.style.width = `${maxX}px`;
    layer.style.height = `${maxY}px`;
  };

  const draw = () => {
    layer.replaceChildren(
      ...flow.nodes.map((n) => {
        const meta = S.nodeTypes?.[n.type] || { label: n.type };
        const r = results[n.id];
        const head = h("div.node-head", h("span.ico-wrap.sm", icon(NODE_ICON[n.type] || "flows", 14)), h("b", meta.label), h("span", { style: { flex: 1 } }), h("button.node-x", { title: "Run up to here", onclick: (e) => (e.stopPropagation(), run(n.id)) }, "▶"), h("button.node-x", { title: "Delete", onclick: (e) => { e.stopPropagation(); flow.nodes = flow.nodes.filter((x) => x.id !== n.id); flow.edges = flow.edges.filter((x) => x.from !== n.id && x.to !== n.id); draw(); } }, "✕"));
        const inPort = takesInputs(n.type) ? h("div.port.in", { title: "Input - drag from here to a node that feeds this one", onpointerdown: (e) => startLink(e, n.id, "in") }) : null;
        const outPort = h("div.port.out", { title: "Drag onto another node to connect", onpointerdown: (e) => startLink(e, n.id, "out") });
        const el = h("div.node", { "data-id": n.id, class: r?.status || "", style: { left: `${n.x}px`, top: `${n.y}px`, width: `${NODE_W}px` } }, inPort, outPort, head, h("div.node-body", ...nodeBody(n)));
        head.onpointerdown = (e) => {
          if (e.target.closest("button")) return;
          e.preventDefault();
          const sx = e.clientX - n.x;
          const sy = e.clientY - n.y;
          head.setPointerCapture(e.pointerId);
          head.onpointermove = (ev) => {
            n.x = Math.max(0, Math.round(ev.clientX - sx));
            n.y = Math.max(0, Math.round(ev.clientY - sy));
            el.style.left = `${n.x}px`;
            el.style.top = `${n.y}px`;
            drawWires();
          };
          head.onpointerup = () => (head.onpointermove = null);
        };
        return el;
      }),
    );
    if (!flow.nodes.length) layer.append(h("div.canvas-empty", h("div", { style: { fontFamily: "var(--serif)", fontSize: "26px" } }, "Start a flow"), h("div.small.muted", "Describe it above and let Robin build it, or add nodes from the toolbar. Paste an image (Ctrl+V) or drop files here to add them. To connect, drag from a node's right dot and let go anywhere on the next node - one node can take many inputs.")));
    requestAnimationFrame(drawWires);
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
    liveWire = document.createElementNS("http://www.w3.org/2000/svg", "path");
    liveWire.classList.add("live");
    wires.append(liveWire);
    board.classList.add("linking");
    let hover = null;
    const nodeAt = (ev) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.(".node");
      return el && el.dataset.id !== id && layer.contains(el) ? el : null;
    };
    const move = (ev) => {
      const r = layer.getBoundingClientRect();
      const x = ev.clientX - r.left, y = ev.clientY - r.top;
      liveWire.setAttribute("d", dir === "out" ? path(ax, ay, x, y) : path(x, y, ax, ay));
      const t = nodeAt(ev);
      if (t !== hover) {
        hover?.classList.remove("link-target");
        hover = t;
        hover?.classList.add("link-target");
      }
      // scroll the board when dragging near its edges
      const b = board.getBoundingClientRect();
      if (ev.clientX > b.right - 30) board.scrollLeft += 12; else if (ev.clientX < b.left + 30) board.scrollLeft -= 12;
      if (ev.clientY > b.bottom - 30) board.scrollTop += 12; else if (ev.clientY < b.top + 30) board.scrollTop -= 12;
    };
    const up = (ev) => {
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
  let pointer = null; // last mouse position over the board, in canvas coordinates
  board.addEventListener("pointermove", (e) => {
    const r = layer.getBoundingClientRect();
    pointer = { x: e.clientX - r.left, y: e.clientY - r.top, target: e.target };
  });
  board.addEventListener("pointerleave", () => (pointer = null));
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
        target = null;
      } else {
        const base = pointer ? { x: Math.max(0, Math.round(pointer.x - NODE_W / 2)), y: Math.max(0, Math.round(pointer.y - 30)) } : { x: 40 + (flow.nodes.length % 4) * 290, y: 40 + Math.floor(flow.nodes.length / 4) * 240 };
        flow.nodes.push({ id: newId(), type: "media", x: base.x + i * 30, y: base.y + i * 30, data: { mediaId: m.id } });
      }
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
    const r = layer.getBoundingClientRect();
    pointer = { x: e.clientX - r.left, y: e.clientY - r.top, target: e.target };
    addFiles(files);
  });

  const addNode = (type) => {
    const i = flow.nodes.length;
    const id = newId();
    flow.nodes.push({ id, type, x: 40 + (i % 4) * 290, y: 40 + Math.floor(i / 4) * 240, data: {} });
    draw();
  };
  const save = async () => {
    flow.name = nameIn.value || flow.name;
    flow = (await post("/api/canvases", flow)).canvas;
    await refreshState();
    fillFlowSel();
    toast("Flow saved", "ok");
  };
  const run = async (onlyNodeId) => {
    if (!flow.nodes.length) return toast("Add some nodes first");
    const { job } = await post("/api/canvases/run", { nodes: flow.nodes, edges: flow.edges, onlyNodeId });
    status.textContent = "Running…";
    track(job, async (j) => {
      status.textContent = j.status === "running" ? j.message : j.status === "failed" ? `⚠ ${j.error}` : "Done";
      const nodes = j.result?.nodes;
      if (nodes) {
        const fresh = Object.values(nodes).flatMap((r) => r.media || []).filter((id) => !byId(id));
        if (fresh.length) mediaCache = (await api("/api/media?limit=2000")).media;
        results = { ...nodes };
        draw();
      }
    });
  };
  const describe = h("input", { type: "text", placeholder: "Describe the flow you want, e.g. product photo → 3 lifestyle shots → animate the best one with a voiceover" });
  const build = async (e) => {
    if (!describe.value.trim()) return toast("Describe the flow");
    const out = await busy(e.currentTarget, () => post("/api/canvases/build", { description: describe.value }));
    flow = { name: out.name || "New flow", nodes: out.nodes, edges: out.edges };
    nameIn.value = flow.name;
    results = {};
    draw();
  };
  describe.onkeydown = (e) => e.key === "Enter" && build({ currentTarget: e.target.nextSibling || e.target });

  const toolbar = h("div.canvas-toolbar",
    ...Object.entries(S.nodeTypes || {}).map(([k, v]) => h("button.btn.sm", { onclick: () => addNode(k), title: `Add ${v.label}` }, icon(NODE_ICON[k] || "plus", 14), v.label)),
  );
  fillFlowSel();
  root.append(
    page(
      "Flows",
      "Build reusable pipelines on a canvas: connect files, prompts, Claude, image, video, voice and lip-sync nodes, then run the whole thing or one branch.",
      h("div.card.stack", { style: { gap: "10px" } },
        h("div.row", { style: { flexWrap: "nowrap" } }, describe, h("button.btn.primary", { onclick: build }, icon("agent", 16), "Build with Robin")),
        h("div.row.between", h("div.row", nameIn, flowSel, h("button.btn.sm.ghost", { onclick: () => ((flow = { name: "Untitled flow", nodes: [], edges: [] }), (nameIn.value = flow.name), (results = {}), draw()) }, "New")), h("div.row", status, h("button.btn", { onclick: save }, "Save"), h("button.btn.primary", { onclick: () => run() }, "▶ Run flow"))),
        toolbar,
      ),
      board,
      h("div.row", { style: { marginTop: "10px" } }, h("span.small.muted", "Simple step-by-step recipes are still in "), h("a.small", { href: "#/flows", style: { color: "var(--accent2)" } }, "Recipes →")),
    ),
  );
  draw();
}
