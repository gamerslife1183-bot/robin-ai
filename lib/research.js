// Research tools (Discover, Radar, X-ray, Reviews) - Claude with live web search + web fetch.
import { chat } from "../providers/anthropic.js";
import { localResearch } from "./localweb.js";
import { getConfig, getDb, saveDb, uid } from "./store.js";
import { brandContext, useLocalBrain } from "./engine.js";
import { splitModel } from "./models.js";
import { extractJson } from "./util.js";

export const WEB_TOOLS = [
  { type: "web_search_20260318", name: "web_search", max_uses: 8 },
  { type: "web_fetch_20260318", name: "web_fetch", max_uses: 6 },
];

function claudeModel() {
  const id = getConfig().defaults.llm;
  return id.startsWith("anthropic:") ? splitModel(id).model : "claude-opus-5-5";
}

/** Runs a web-research task. Returns { data (parsed JSON or null), text, sources:[{title,url}] }. */
export async function webResearch({ system, prompt }) {
  if (useLocalBrain()) return localResearch({ system, prompt });
  const messages = [{ role: "user", content: prompt }];
  const sources = new Map();
  let text = "";
  for (let i = 0; i < 6; i++) {
    let res;
    try {
      res = await chat({ model: claudeModel(), system: system + brandContext(), messages, tools: WEB_TOOLS, effort: "medium", maxTokens: 16000 });
    } catch (e) {
      if (/web_search|web_fetch|not enabled|not allowed/i.test(e.message)) throw new Error(`Web research isn't enabled for your Anthropic organization. Turn on web search in the Claude Console (Settings → Privacy / Tools), then try again. (${e.message})`);
      throw e;
    }
    for (const b of res.content) {
      if (b.type === "web_search_tool_result" && Array.isArray(b.content)) for (const r of b.content) if (r.url) sources.set(r.url, r.title || r.url);
      if (b.type === "text") {
        text += b.text;
        for (const c of b.citations || []) if (c.url) sources.set(c.url, c.title || c.url);
      }
    }
    if (res.stop_reason === "refusal") throw new Error("Claude declined this research request - try rephrasing.");
    if (res.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: res.content });
  }
  return { data: extractJson(text), text, sources: [...sources].slice(0, 30).map(([url, title]) => ({ url, title })) };
}

const SYS = `You are Robin's research analyst for performance UGC advertising. You use web search and web fetch to find current, real information (TikTok Creative Center, Meta Ad Library, brand sites, Reddit, Trustpilot, Amazon reviews, YouTube, news). Prefer recent sources. Never invent URLs, stats or quotes - if you can't verify something, say so. Finish with ONLY the requested JSON (no prose after it).`;

export async function discover({ niche, platform = "TikTok", notes = "" }) {
  return webResearch({
    system: SYS,
    prompt: `Find what's working RIGHT NOW in short-form UGC ads and organic content for: ${niche || "(the active brand's niche)"}. Platform focus: ${platform}. ${notes}
Return JSON: {"summary":"2-3 sentences","trends":[{"title":"","format":"e.g. green-screen reaction, GRWM, street interview","hook":"example opening line","why":"why it works now","example_url":"a real URL if found, else empty","platform":""}],"hooks":["10 hook lines adapted for this niche"],"angles":[{"angle":"","audience":"","emotion":""}],"sounds_or_memes":["current sounds/memes/formats if relevant"]}`,
  });
}

export async function xray({ competitor, url = "" }) {
  return webResearch({
    system: SYS,
    prompt: `X-ray the paid media and creative strategy of the competitor: ${competitor} ${url ? `(${url})` : ""}.
Look at their website/landing pages, offers, Meta Ad Library presence, TikTok presence, reviews and press. Explain how they acquire customers.
Return JSON: {"summary":"","positioning":"","audiences":[""],"offers":[{"offer":"","where":""}],"funnel":[{"stage":"awareness|consideration|conversion|retention","tactics":[""],"creative_formats":[""],"ctas":[""]}],"landing_pages":[{"url":"","purpose":"","notes":""}],"messaging_angles":[""],"creative_patterns":[""],"weaknesses":[""],"how_to_beat_them":[""],"ad_library_url":"https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&q=${encodeURIComponent(competitor)}&search_type=keyword_unordered"}`,
  });
}

export async function reviews({ product, notes = "" }) {
  return webResearch({
    system: SYS,
    prompt: `Mine customer reviews and discussions (Trustpilot, Amazon, Reddit, YouTube comments, forums) about: ${product || "(the active brand's product and its category)"}. ${notes}
Extract real voice-of-customer language.
Return JSON: {"summary":"","rating_overview":"what ratings/sentiment look like across sources","pain_points":[{"pain":"","quote":"real short quote","source":""}],"desires":[{"desire":"","quote":"","source":""}],"objections":[{"objection":"","how_to_handle":""}],"praise":[{"theme":"","quote":""}],"words_customers_use":[""],"hooks_from_reviews":["10 UGC hooks written in customers' own words"],"competitor_mentions":[""]}`,
  });
}

// ---------- Radar: tracked competitors ----------
export async function radarScan(id) {
  const db = getDb();
  const c = db.competitors.find((x) => x.id === id);
  if (!c) throw new Error("Competitor not found");
  const last = c.reports?.[0];
  const r = await webResearch({
    system: SYS,
    prompt: `Daily radar scan of competitor ${c.name} ${c.website ? `(${c.website})` : ""}. ${c.notes || ""}
Find their latest: product launches, offers/discounts, new ads or creative themes (Meta Ad Library, TikTok), influencer/UGC partnerships, press, review sentiment shifts.
${last ? `Previous scan (${new Date(last.at).toDateString()}) summary: ${last.data?.summary || last.text?.slice(0, 800)}\nHighlight what CHANGED since then.` : ""}
Return JSON: {"summary":"","changes":[""],"new_offers":[""],"ad_themes":[""],"winning_hooks":[""],"threat_level":"low|medium|high","opportunities":["how we can respond"],"ad_library_url":"https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&q=${encodeURIComponent(c.name)}&search_type=keyword_unordered"}`,
  });
  const report = { id: uid("r_"), at: Date.now(), ...r };
  c.reports = [report, ...(c.reports || [])].slice(0, 20);
  c.lastScan = report.at;
  saveDb();
  return { competitor: c };
}

// Ad finder: currently-running ads for a keyword/brand, found on the web.
export async function adFinder({ query, platform = "Meta", country = "US", media = "all" }) {
  return webResearch({
    system: SYS,
    prompt: `Find ads currently running (or very recently) on ${platform} for: ${query}. Country: ${country}. Media type: ${media}.
Use the Meta Ad Library, TikTok Creative Center top ads, brand pages and ad-spy write-ups you can reach. Prefer ads with signs of longevity/scale (running for weeks, many variations).
Return JSON: {"summary":"","ads":[{"brand":"","hook":"opening line or visual","format":"UGC talking head / demo / slideshow / etc","offer":"","cta":"","running_since":"if known","url":"real link if found","why_it_works":""}],"patterns":["common patterns across these ads"],"ideas_for_us":["5 ad ideas inspired by these, for our brand"]}`,
  });
}
