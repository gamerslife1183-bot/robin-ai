// UI for the in-browser "Your GPU" generator: a full page for visitors without the Robin app,
// and a helper the Studio uses when "Your GPU" is picked as the model.
import { h, toast, chipGroup, confirmBox } from "./core.js";
import * as G from "./gpu.js";

export const GPU_MODEL_ID = "browser:gpu";

// ---------------------------------------------------------------- gallery kept in this browser (IndexedDB)
const DB = "robin-gallery";
const idb = () => new Promise((ok, bad) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore("images", { keyPath: "id" });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => bad(r.error);
});
const tx = async (mode, fn) => {
  const db = await idb();
  return new Promise((ok, bad) => {
    const t = db.transaction("images", mode);
    const out = fn(t.objectStore("images"));
    t.oncomplete = () => ok(out?.result ?? out);
    t.onerror = () => bad(t.error);
  });
};
export const galleryAdd = (rec) => tx("readwrite", (s) => s.put(rec));
export const galleryList = async () => (await tx("readonly", (s) => s.getAll())).sort((a, b) => b.createdAt - a.createdAt);
export const galleryDelete = (id) => tx("readwrite", (s) => s.delete(id));

const download = (blob, name) => {
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};

// ---------------------------------------------------------------- status line
export function gpuStatus() {
  const el = h("div.row", { style: { gap: "8px", flexWrap: "wrap" } }, h("span.badge", "checking your GPU…"));
  (async () => {
    const s = await G.gpuSupport();
    const ready = s.ok && (await G.isDownloaded());
    el.replaceChildren(
      h(`span.badge${s.ok ? ".ok" : ".bad"}`, s.ok ? `Your GPU: ${s.gpu}` : "WebGPU not available"),
      s.ok ? h("span.badge", ready ? "Model ready on this device" : `${G.MODEL_INFO.downloadGB} GB one-time download`) : h("span.small.muted", s.why),
    );
  })();
  return el;
}

// One pending card in a results grid, with live progress.
export function pendingCard(grid, prompt) {
  const msg = h("div.pending-msg", "Starting…");
  const bar = h("div", { style: { width: "2%" } });
  const el = h("div.mcard.pending", h("div.thumb", h("div.spin"), msg), h("div.meta", prompt), h("div", { style: { padding: "0 10px 10px" } }, h("div.progress", bar)));
  grid.querySelector(".empty")?.remove();
  grid.prepend(el);
  return {
    el,
    progress: (p) => {
      msg.textContent = p.text;
      bar.style.width = `${Math.max(2, p.pct)}%`;
    },
    fail: (e) => el.replaceWith(h("div.mcard.failed", h("div.thumb", "⚠ ", e.message || String(e)), h("div.meta", "Your GPU"))),
  };
}

// Generate n images on this device. Calls onImage(result) for each finished picture.
export async function runOnGpu({ prompt, aspect, n = 1, grid, onImage }) {
  const s = await G.gpuSupport();
  if (!s.ok) throw new Error(s.why);
  const cards = Array.from({ length: n }, () => pendingCard(grid, prompt));
  for (const card of cards) {
    try {
      const r = await G.generate({ prompt, aspect, onProgress: card.progress });
      await onImage(r, card);
    } catch (e) {
      card.fail(e);
      cards.slice(cards.indexOf(card) + 1).forEach((c) => c.el.remove());
      throw e;
    }
  }
}

// ---------------------------------------------------------------- full page (no Robin app needed)
export function gpuPage({ installCard, topBar }) {
  const ta = h("textarea", { rows: 4, placeholder: "Describe the image… e.g. a 25-year-old woman in a cozy kitchen holding a green smoothie, laughing, phone selfie" });
  const aspect = chipGroup(["9:16", "1:1", "4:5", "3:4", "16:9"].map((a) => [a, a === "9:16" ? "9:16 · Reels/TikTok" : a]), "9:16");
  const n = chipGroup([[1, "1"], [2, "2"], [4, "4"]], 1);
  const grid = h("div.media-grid", h("div.empty", "Your pictures appear here. They stay on this device."));
  const show = (rec) => {
    const url = URL.createObjectURL(rec.blob);
    return h("div.mcard",
      h("div.thumb", h("img", { src: url, alt: rec.prompt, loading: "lazy" })),
      h("div.meta", rec.prompt),
      h("div.row", { style: { padding: "0 10px 10px", gap: "6px" } },
        h("button.btn.sm", { onclick: () => download(rec.blob, `robin-${rec.id}.png`) }, "⬇ Download"),
        h("button.btn.sm", { title: "Delete", onclick: async (e) => { await galleryDelete(rec.id); e.currentTarget.closest(".mcard").remove(); } }, "🗑"),
      ),
    );
  };
  galleryList().then((items) => {
    if (items.length) grid.replaceChildren(...items.map(show));
  }).catch(() => {});

  const go = async (e) => {
    const prompt = ta.value.trim();
    if (!prompt) return toast("Write a prompt first");
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await runOnGpu({
        prompt, aspect: aspect.value, n: n.value, grid,
        onImage: async (r, card) => {
          const rec = { id: `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, prompt, aspect: aspect.value, blob: r.blob, seed: r.seed, createdAt: Date.now() };
          await galleryAdd(rec).catch(() => {});
          card.el.replaceWith(show(rec));
          toast(`Made on your GPU in ${(r.ms / 1000).toFixed(1)} s`);
        },
      });
    } catch (err) {
      toast(err.message || String(err), "bad");
    } finally {
      btn.disabled = false;
    }
  };

  const remove = h("button.btn.sm", { onclick: async () => { if (!(await confirmBox("Remove the downloaded model?", `It frees about ${G.MODEL_INFO.downloadGB} GB in this browser and downloads again next time you use it.`, { ok: "Remove" }))) return; await G.deleteModel(); toast("Model removed from this browser"); } }, "Remove downloaded model");

  return h("div.page", { style: { maxWidth: "1100px", margin: "28px auto" } },
    topBar || null,
    h("h1", "Make images on your own GPU"),
    h("p.muted", "Nothing to install. Robin runs the image model right here in your browser, on your graphics card. Your prompts and pictures never leave this device and it's free. The first time, your browser downloads the model once and keeps it."),
    h("div.grid", { style: { gridTemplateColumns: "minmax(300px, 380px) 1fr", gap: "18px", alignItems: "start", marginTop: "18px" } },
      h("div.card.stack",
        gpuStatus(),
        h("div.field", h("label", "Prompt"), ta),
        h("div.field", h("label", "Aspect ratio"), aspect.el || aspect),
        h("div.field", h("label", "Images"), n.el || n),
        h("button.btn.primary.block", { onclick: go }, "Generate on my GPU"),
        h("div.small.muted", `${G.MODEL_INFO.name} · ${G.MODEL_INFO.license}. Works in Chrome and Edge on a computer with a graphics card.`),
        h("div.row", remove),
      ),
      h("div.card", h("h2", { style: { marginTop: 0 } }, "Your pictures"), grid),
    ),
    installCard || null,
  );
}
