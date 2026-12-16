import { S, api, h, refreshState, track, toast, keyOk, icon, HOSTED, BASE, copyBtn, auth } from "./core.js";
import * as V1 from "./views.js";
import * as V2 from "./views2.js";
import * as V3 from "./views3.js";
import { gpuPage } from "./gpu-ui.js";
import { installSelects } from "./select-ui.js";

installSelects(); // Robin-styled dropdowns everywhere
import { authStatus, signIn, chooseNewPassword, signOut, avatar, account, connectScreen } from "./auth-ui.js";
const V = { ...V1, ...V2, ...V3, account };

export const NAV = [
  ["Main", [
    ["home", "home", "Dashboard"],
    ["agent", "agent", "Robin Agent"],
    ["formats", "scenes", "Ad Formats"],
    ["studio", "studio", "Studio"],
  ]],
  ["Create", [
    ["talking", "talking", "Talking Actors"],
    ["product", "product", "Product in Hand"],
    ["actors", "actors", "AI Actors"],
    ["blasts", "plus", "Actor Blasts"],
    ["scenes", "scenes", "Scene Builder"],
    ["switchActor", "switch", "Switch Actor"],
    ["editor", "editor", "Magic Editor"],
    ["lookalike", "lookalike", "Lookalike"],
    ["carousel", "library", "Carousels"],
  ]],
  ["Edit & sound", [
    ["timeline", "timeline", "Editor"],
    ["videoTools", "video", "Video Tools"],
    ["sound", "sound", "Sound"],
    ["dub", "dub", "Dubbing"],
    ["enhanceMedia", "enhance", "Enhance"],
  ]],
  ["Research & write", [
    ["discover", "discover", "Discover"],
    ["adFinder", "search", "Ad Finder"],
    ["radar", "radar", "Radar"],
    ["xray", "xray", "X-ray"],
    ["reviews", "reviews", "Review Miner"],
    ["copylab", "copylab", "CopyLab"],
    ["scripts", "scripts", "Script Lab"],
    ["canvas", "flows", "Flows"],
    ["flows", "switch", "Recipes"],
  ]],
  ["Workspace", [
    ["library", "library", "Library"],
    ["brands", "brands", "Brand Brain"],
    ["memory", "memory", "Memory & Skills"],
    ["usage", "usage", "Usage"],
    ["connect", "connect", "Connect Claude"],
    ["account", "actors", "Account & team"],
    ["settings", "settings", "Settings"],
  ]],
];
const TITLES = Object.fromEntries(NAV.flatMap(([, items]) => items.map(([r, , t]) => [r, t])));
const DESCRIPTIONS = {
  home: "Overview, recent creations",
  agent: "Chat with Claude - it plans and generates",
  studio: "Every image & video model",
  talking: "Actor + script → talking video",
  product: "Your product in a creator's hand",
  actors: "Cast consistent AI creators",
  editor: "Edit images with words",
  lookalike: "Recreate a reference scene",
  scripts: "Hooks and UGC scripts",
  copylab: "Break down and remake ads",
  flows: "Simple step-by-step recipes",
  canvas: "Node canvas: connect and run",
  formats: "Pick a proven ad format",
  blasts: "Batch-cast actors and scenes",
  carousel: "Topic → ready-to-post slides",
  videoTools: "Extend, merge, cut out",
  adFinder: "Ads running now + why they work",
  library: "All your files",
  brands: "Your brand's details",
  account: "Profile, Google sign-in, team",
  settings: "API keys, local models, defaults",
  scenes: "Storyboard → keyframes → multi-scene video",
  switchActor: "Swap the person in any video",
  timeline: "Trim, text, music, captions → MP4",
  sound: "Voiceover, SFX, music, mixing",
  dub: "Translate + lip-sync videos",
  enhanceMedia: "Upscale, remove background, captions",
  discover: "What's trending in your niche",
  radar: "Track competitors' moves",
  xray: "How a competitor gets customers",
  reviews: "Customer language → hooks",
  memory: "Facts Robin remembers, /skills",
  usage: "Spend across providers",
  connect: "Use Robin inside Claude",
};

// Slim icon rail. A string is a single page; an object is a group that opens a flyout.
const RAIL = [
  ["home", "home", "Home"],
  ["agent", "agent", "Agent"],
  ["studio", "studio", "Studio"],
  { id: "create", ico: "create", label: "Create", items: ["formats", "talking", "product", "actors", "blasts", "scenes", "switchActor", "editor", "lookalike", "carousel"] },
  { id: "edit", ico: "timeline", label: "Edit", items: ["timeline", "videoTools", "sound", "dub", "enhanceMedia"] },
  { id: "research", ico: "discover", label: "Research", items: ["discover", "adFinder", "radar", "xray", "reviews", "copylab", "scripts"] },
  { id: "flows", ico: "flows", label: "Flows", items: ["canvas", "flows"] },
  ["library", "library", "Media"],
  { id: "brain", ico: "memory", label: "Brain", items: ["brands", "memory"] },
  ["connect", "connect", "MCP"],
];
const NAV_ICON = Object.fromEntries(NAV.flatMap(([, items]) => items.map(([r, ico]) => [r, ico])));
let openGroup = null;

function closeFlyout() {
  openGroup = null;
  const f = document.getElementById("flyout");
  f.classList.remove("open");
  document.querySelectorAll(".rail-item.open").forEach((x) => x.classList.remove("open"));
}
function openFlyout(g, anchor) {
  const f = document.getElementById("flyout");
  if (openGroup === g.id) return closeFlyout();
  openGroup = g.id;
  document.querySelectorAll(".rail-item.open").forEach((x) => x.classList.remove("open"));
  anchor.classList.add("open");
  f.replaceChildren(
    h("div.flyout-title", g.label),
    ...g.items.map((r) => h("a.fly-item", { href: `#/${r}`, class: r === current ? "active" : "", onclick: closeFlyout }, h("span.fly-ico", icon(NAV_ICON[r] || "home", 17)), h("span", h("b", TITLES[r]), h("small", DESCRIPTIONS[r] || "")))),
  );
  const r = anchor.getBoundingClientRect();
  f.style.top = `${Math.max(12, Math.min(r.top - 8, window.innerHeight - g.items.length * 58 - 70))}px`;
  f.classList.add("open");
}
document.addEventListener("click", (e) => { if (openGroup && !e.target.closest("#flyout, .rail-item")) closeFlyout(); });
document.addEventListener("keydown", (e) => e.key === "Escape" && closeFlyout());

function renderNav(active) {
  const running = Number(document.getElementById("jobs-count")?.textContent || 0);
  document.getElementById("nav").replaceChildren(
    ...RAIL.map((it) => {
      if (Array.isArray(it)) {
        const [r, ico, label] = it;
        return h("a.rail-item", { href: `#/${r}`, class: r === active ? "active" : "", title: TITLES[r], onclick: closeFlyout }, icon(ico, 20), h("span", label), r === "library" && running ? h("i.rail-tag", running) : null);
      }
      const el = h("button.rail-item", { class: it.items.includes(active) ? "active" : "", title: it.label }, icon(it.ico, 20), h("span", it.label));
      el.onclick = (e) => (e.stopPropagation(), openFlyout(it, el));
      return el;
    }),
  );
  const all = ["anthropic", "google", "openai", "fal", "replicate", "elevenlabs"];
  const on = all.filter(keyOk).length;
  const brand = S.brands.find((b) => b.id === S.activeBrandId);
  document.getElementById("sidebar-foot").replaceChildren(
    h("a.rail-brand", { href: "#/brands", title: brand ? `Active brand: ${brand.name} - Robin writes for it. Click to edit or switch.` : "Brand Brain - tell Robin about your brand", class: (active === "brands" ? "active " : "") + (brand ? "on" : "") }, h("span.tile", icon("brands", 17)), h("span.lbl", brand ? brand.name : "Brand")),
    h("a.rail-keys", { href: "#/settings", title: `${on}/${all.length} providers connected - manage keys`, class: on ? "" : "none" }, icon("connect", 15), h("b", `${on}/${all.length}`)),
    h("a.rail-icon", { href: "#/usage", title: "Usage", class: active === "usage" ? "active" : "" }, icon("usage", 19)),
    h("a.rail-icon", { href: "#/settings", title: "Settings", class: active === "settings" ? "active" : "" }, icon("gear", 19)),
    ...(S.me && !S.meLocal ? [h("a.rail-user", { href: "#/account", title: `Signed in as ${S.me.name || S.me.email} (${S.me.role}) - account & team`, class: active === "account" ? "active" : "" }, avatar(S.me, 30)), h("button.rail-icon", { title: "Sign out", onclick: signOut }, icon("logout", 18))] : []),
  );
  const crumbs = document.getElementById("crumbs");
  if (crumbs) crumbs.textContent = TITLES[active] || "Robin";
}

// ---------- search / command palette ----------
function setupSearch() {
  const input = document.getElementById("search-input");
  const box = document.getElementById("search-results");
  let items = [];
  let sel = 0;
  let media = [];
  const close = () => box.classList.remove("open");
  const go = (it) => {
    close();
    input.value = "";
    input.blur();
    it.run();
  };
  const render = () => {
    box.replaceChildren(...items.map((it, i) => h("div.sr", { class: i === sel ? "on" : "", onmousedown: (e) => (e.preventDefault(), go(it)) }, it.icon, h("span", it.label), h("small", it.hint || ""))));
    box.classList.toggle("open", items.length > 0);
  };
  const update = () => {
    const q = input.value.trim().toLowerCase();
    const pages = Object.entries(TITLES)
      .filter(([r, t]) => !q || t.toLowerCase().includes(q) || DESCRIPTIONS[r]?.toLowerCase().includes(q))
      .map(([r, t]) => ({ icon: icon(NAV.flatMap(([, x]) => x).find((x) => x[0] === r)[1]), label: t, hint: DESCRIPTIONS[r], run: () => (location.hash = `#/${r}`) }));
    const models = q
      ? Object.values(S.models).flat().filter((m) => m.name.toLowerCase().includes(q)).slice(0, 4).map((m) => ({ icon: icon(m.id.includes("veo") || m.id.includes("sora") || S.models.video.includes(m) ? "video" : "studio"), label: m.name, hint: "model", run: () => (location.hash = S.models.video.includes(m) ? "#/studio" : "#/studio") }))
      : [];
    const files = q ? media.filter((m) => (m.prompt || "").toLowerCase().includes(q)).slice(0, 4).map((m) => ({ icon: icon(m.kind === "video" ? "video" : "studio"), label: (m.prompt || m.source).slice(0, 60), hint: m.kind, run: () => (location.hash = "#/library") })) : [];
    items = [...pages.slice(0, q ? 6 : 8), ...models, ...files];
    if (q) items.push({ icon: icon("agent"), label: `Ask Robin: “${input.value.trim()}”`, hint: "agent", run: () => { sessionStorage.setItem("robin:agent", JSON.stringify({ text: input.value.trim() })); location.hash = "#/agent"; } });
    sel = 0;
    render();
  };
  input.addEventListener("focus", async () => {
    update();
    media = (await api("/api/media?limit=200").catch(() => ({ media: [] }))).media;
  });
  input.addEventListener("input", update);
  input.addEventListener("blur", () => setTimeout(close, 120));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") (sel = Math.min(items.length - 1, sel + 1)), render(), e.preventDefault();
    else if (e.key === "ArrowUp") (sel = Math.max(0, sel - 1)), render(), e.preventDefault();
    else if (e.key === "Enter" && items[sel]) go(items[sel]);
    else if (e.key === "Escape") close(), input.blur();
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      input.focus();
    }
  });
}

let current = "home";
async function route() {
  const r = (location.hash.replace(/^#\/?/, "") || "home").split("?")[0];
  const name = TITLES[r] ? r : "home";
  current = name;
  closeFlyout();
  renderNav(name);
  const root = document.getElementById("view");
  root.replaceChildren();
  root.scrollTop = 0;
  try {
    await V[name](root);
  } catch (e) {
    console.error(e);
    root.append(h("div.empty", `Something went wrong: ${e.message}`));
  }
}

// Signed in? Otherwise show the sign-in screen (Robin's own page and the online page alike).
async function ensureSignedIn() {
  const st = await authStatus();
  if (st.legacy) return setTimeout(() => toast("Your Robin app is an older version. Run the install command again to get accounts and Google sign-in."), 1500);
  let me = await api("/api/me").catch(() => null);
  if (!me) {
    await signIn(st);
    me = await api("/api/me");
  }
  if (me.user.mustChange) me.user = await chooseNewPassword(me.user);
  S.me = me.user;
  S.meLocal = me.local;
  auth.mediaToken = me.mediaToken || "";
}

let signingIn = false;
window.addEventListener("robin:signed-out", async () => {
  if (signingIn || !S.me) return;
  signingIn = true;
  auth.token = "";
  await signIn(await authStatus());
  location.reload();
});

async function boot() {
  await ensureSignedIn();
  await refreshState();
  V.installActions();
  setupSearch();
  window.addEventListener("robin:brands", () => renderNav(current));
  window.addEventListener("hashchange", async () => {
    await refreshState().catch(() => {});
    route();
  });
  const { jobs } = await api("/api/jobs?limit=20");
  jobs.filter((j) => j.status === "running").forEach((j) => track(j));
  document.getElementById("jobs-pill").onclick = () => (location.hash = "#/library");
  route();
}

// Online interface without the Robin app running: sign-in comes first. It waits for the app and opens
// the normal sign-in once it starts. "Skip for now" makes images in the browser on the visitor's GPU.
const SKIP_KEY = "robinSkipSignIn";
const findRobin = async () => {
  try {
    const r = await fetch(`${BASE}/api/auth/status`);
    return r.ok || r.status === 404;
  } catch {
    return false;
  }
};
function notRunning() {
  if (sessionStorage.getItem(SKIP_KEY)) return gpuOnly();
  connectScreen({ findRobin, onSkip: () => { sessionStorage.setItem(SKIP_KEY, "1"); gpuOnly(); } });
}
function gpuOnly() {
  const win = 'irm https://raw.githubusercontent.com/gamerslife1183-bot/robin-ai/main/install.ps1 | iex';
  const mac = 'curl -fsSL https://raw.githubusercontent.com/gamerslife1183-bot/robin-ai/main/install.sh | bash';
  const code = (t) => h("pre.prompt-box", { style: { margin: 0, fontSize: "12.5px", whiteSpace: "pre-wrap", color: "var(--text)" } }, t);
  const status = h("span.badge", "not running");
  const openBtn = h("button.btn.primary", { style: { display: "none" }, onclick: () => { sessionStorage.removeItem(SKIP_KEY); location.reload(); } }, "Sign in to the full studio");
  const install = h("div.card.stack", { style: { marginTop: "18px" } },
    h("div.row.between", h("h2", { style: { margin: 0 } }, "Want videos, the Robin agent and every tool?"), h("div.row", status, openBtn)),
    h("div.small.muted", `Install the free Robin app once. It also runs on your PC with your own keys, and this page connects to it by itself (looking at ${BASE}).`),
    h("div.grid.cols-2",
      h("div.stack", h("div.small", h("b", "Windows"), " (PowerShell)"), code(win), h("div.row", copyBtn(win, "Copy"))),
      h("div.stack", h("div.small", h("b", "macOS / Linux"), " (Terminal)"), code(mac), h("div.row", copyBtn(mac, "Copy"))),
    ),
    h("div.small.muted", "If your browser asks to let this site access devices on your local network, choose Allow: that's how it reaches the Robin app."),
  );
  const back = h("div.row", { style: { marginBottom: "6px" } },
    h("button.btn.sm.ghost", { onclick: () => { sessionStorage.removeItem(SKIP_KEY); notRunning(); } }, "← Sign in instead"));
  document.getElementById("crumbs").textContent = "Your GPU";
  document.getElementById("view").replaceChildren(gpuPage({ installCard: install, topBar: back }));
  const look = async () => {
    if (await findRobin()) {
      status.className = "badge ok";
      status.textContent = "Robin app found";
      openBtn.style.display = "";
    } else setTimeout(look, 4000);
  };
  setTimeout(look, 4000);
}

boot().catch((e) => {
  if (HOSTED) return notRunning();
  document.getElementById("view").append(h("div.empty", `Could not reach the Robin server: ${e.message}`));
});
