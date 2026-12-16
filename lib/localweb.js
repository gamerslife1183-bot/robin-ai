// Web search and page reading for the local brain (Ollama). Claude searches the web by itself; a local model
// can't, so Robin does it for it: web search (Tavily or Brave with a free key, else DuckDuckGo), then reads the top pages as plain text.
import * as local from "../providers/local.js";
import { brandContext } from "./engine.js";
import { extractJson } from "./util.js";
import { getConfig } from "./store.js";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const decode = (s = "") =>
  s
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
const strip = (html = "") => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

function realUrl(href = "") {
  const h = decode(href);
  const m = /[?&]uddg=([^&]+)/.exec(h);
  const u = m ? decodeURIComponent(m[1]) : h.startsWith("//") ? "https:" + h : h;
  return /^https?:\/\//.test(u) && !/duckduckgo\.com\/(y\.js|l\/)/.test(u) ? u : "";
}

// Search APIs with a free plan (Settings → Connections → Web search). Free search pages (DuckDuckGo, Bing)
// block or scramble automated searches, so a key is the reliable way to get live results.
async function tavily(q, max, key) {
  const r = await fetch("https://api.tavily.com/search", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ query: q, max_results: max, search_depth: "basic" }), signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Object.assign(new Error(`Tavily search failed (${r.status})`), { status: r.status });
  return ((await r.json()).results || []).map((x) => ({ title: x.title || x.url, url: x.url, snippet: String(x.content || "").slice(0, 400) }));
}
async function brave(q, max, key) {
  const r = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=${max}`, { headers: { accept: "application/json", "x-subscription-token": key }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Object.assign(new Error(`Brave search failed (${r.status})`), { status: r.status });
  return ((await r.json()).web?.results || []).map((x) => ({ title: strip(x.title || x.url), url: x.url, snippet: strip(x.description || "") }));
}
// Settings → Test for a search key.
export async function testSearch(name) {
  const key = getConfig().keys?.[name];
  if (!key) throw new Error("No key set.");
  const r = await (name === "tavily" ? tavily : brave)("UGC video ads", 3, key);
  return `OK - ${r.length} results`;
}
export const hasSearchKey = () => !!(getConfig().keys?.tavily || getConfig().keys?.brave);

/** Web search for the local brain: Tavily or Brave with a key, else DuckDuckGo (often blocked). [{ title, url, snippet }] */
export async function webSearch(query, max = 6) {
  const q = String(query || "").trim().slice(0, 300);
  if (!q) return [];
  const k = getConfig().keys || {};
  let lastErr;
  for (const [key, fn] of [[k.tavily, tavily], [k.brave, brave]]) {
    if (!key) continue;
    try {
      const out = (await fn(q, max, key)).filter((x) => /^https?:\/\//.test(x.url || ""));
      if (out.length) return out;
    } catch (e) {
      lastErr = e;
    }
  }
  if (lastErr && hasSearchKey()) throw lastErr;
  const tries = [
    () => fetch("https://html.duckduckgo.com/html/", { method: "POST", headers: { "user-agent": UA, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ q, kl: "wt-wt" }), signal: AbortSignal.timeout(12000) }),
    () => fetch(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(12000) }),
  ];
  for (const t of tries) {
    try {
      const r = await t();
      if (!r.ok) continue;
      const html = await r.text();
      const out = [];
      // html.duckduckgo.com: <a class="result__a" href=...>title</a> ... <a class="result__snippet">snippet</a>
      const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|td|div)>)?/g;
      for (let m; (m = re.exec(html)) && out.length < max; ) {
        const url = realUrl(m[1]);
        if (url && !out.some((x) => x.url === url)) out.push({ title: strip(m[2]), url, snippet: strip(m[3] || "") });
      }
      // lite.duckduckgo.com: <a rel="nofollow" href=... class='result-link'>title</a> ... <td class='result-snippet'>
      if (!out.length) {
        const re2 = /<a[^>]+href="([^"]+)"[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>[\s\S]*?class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/g;
        for (let m; (m = re2.exec(html)) && out.length < max; ) {
          const url = realUrl(m[1]);
          if (url && !out.some((x) => x.url === url)) out.push({ title: strip(m[2]), url, snippet: strip(m[3]) });
        }
      }
      if (out.length) return out;
    } catch {}
  }
  return [];
}

/** Reads a web page as plain text (scripts, menus and markup removed). */
export async function webFetch(url, maxChars = 6000) {
  if (!/^https?:\/\//i.test(url || "")) throw new Error("Give a full http(s) URL");
  const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,text/plain;q=0.9,*/*;q=0.5" }, redirect: "follow", signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`The page answered ${r.status}`);
  const type = r.headers.get("content-type") || "";
  if (!/html|text|json|xml/i.test(type)) throw new Error(`Not a text page (${type || "unknown type"})`);
  const raw = (await r.text()).slice(0, 2_000_000);
  const title = strip(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] || "");
  const body = /html/i.test(type)
    ? strip(raw.replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " "))
    : raw.replace(/\s+/g, " ");
  return { url: r.url || url, title, text: body.slice(0, maxChars) };
}

// Same names as Claude's web tools, so the agent's instructions work for both brains.
export const LOCAL_WEB_TOOLS = [
  {
    name: "web_search",
    description: "Search the web. Returns titles, URLs and snippets. Use for trends, competitors, reviews, product facts.",
    input_schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  },
  {
    name: "web_fetch",
    description: "Read a web page as plain text. Use on a URL from web_search to get details.",
    input_schema: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
  },
];

/**
 * The local version of Claude's web research: the model picks search queries, Robin searches and reads the
 * top pages, and the model writes the report from those sources only. Same return shape as webResearch.
 */
export async function localResearch({ system, prompt, onProgress = () => {} }) {
  onProgress?.(10, "Planning searches…");
  let queries = extractJson(
    await local.text({
      system: "You plan web searches. Reply with JSON only.",
      prompt: `Task:\n${prompt}\n\nWrite 4 short, different web search queries (3-8 words each) that would find current, real information for this task. Reply as {"queries":["...","...","...","..."]}.`,
      json: true,
    }).catch(() => ""),
  );
  queries = (Array.isArray(queries) ? queries : queries?.queries || []).filter((q) => typeof q === "string" && q.trim()).slice(0, 4);
  if (!queries.length) queries = [prompt.replace(/\s+/g, " ").slice(0, 120)];

  onProgress?.(25, "Searching the web…");
  const found = [];
  for (const q of queries) {
    for (const r of await webSearch(q, 5)) if (!found.some((x) => x.url === r.url)) found.push({ ...r, query: q });
  }
  if (!found.length) {
    // No live results: answer from the model's own knowledge, and say so plainly.
    onProgress?.(60, "No live web results - answering from the model's own knowledge…");
    const note = hasSearchKey() ? "Web search found nothing for this." : "No live web search: add a free Tavily key in Settings → Connections for current results.";
    const text = await local.text({
      system: `${system}${brandContext()}\n\nYou have NO web access for this answer. Use your own general knowledge, say in the summary that this is not live data, and leave every URL field empty. Never invent URLs, numbers or quotes.`,
      prompt,
      json: true,
      ctx: 16384,
    });
    const data = extractJson(text);
    if (data && typeof data === "object") data.summary = `⚠ ${note} ${data.summary || ""}`.trim();
    return { data, text, sources: [], warning: note };
  }

  // Read the first results of each query (round robin), then the rest as snippets only.
  const order = [];
  for (let i = 0; i < 5; i++) for (const q of queries) { const r = found.filter((x) => x.query === q)[i]; if (r) order.push(r); }
  onProgress?.(45, "Reading the top pages…");
  const pages = (await Promise.all(order.slice(0, 5).map((r) => webFetch(r.url, 3500).then((p) => ({ ...r, text: p.text }), () => null)))).filter(Boolean);
  const read = new Set(pages.map((p) => p.url));
  const sources = [...pages, ...found.filter((r) => !read.has(r.url)).slice(0, 10)];
  const block = sources.map((s, i) => `[${i + 1}] ${s.title}\nURL: ${s.url}\n${s.text ? s.text : `Snippet: ${s.snippet}`}`).join("\n\n");

  onProgress?.(70, "Writing the report…");
  const text = await local.text({
    system: `${system}${brandContext()}\n\nYou can't browse. Robin searched the web for you; the results are below. Use only these sources, cite their URLs exactly as given, and never invent URLs, numbers or quotes. If the sources don't cover something, say so in the JSON.`,
    prompt: `WEB RESULTS (searched ${new Date().toISOString().slice(0, 10)}):\n\n${block}\n\n---\nTASK:\n${prompt}`,
    json: true,
    ctx: 16384,
  });
  return { data: extractJson(text), text, sources: sources.slice(0, 30).map((s) => ({ url: s.url, title: s.title || s.url })) };
}
