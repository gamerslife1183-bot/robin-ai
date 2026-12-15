// Claude via the official Anthropic SDK.
import Anthropic from "@anthropic-ai/sdk";
import { getConfig, logUsage } from "../lib/store.js";

const MTOK = { "claude-opus-5-5": [4, 20], "claude-sonnet-5-5": [2, 10], "claude-haiku-5-5": [0.1, 0.5], "claude-fable-5-2": [8, 40], "claude-opus-5": [5, 25], "claude-sonnet-5": [2, 10] };
function track(model, res) {
  const u = res?.usage;
  if (!u) return res;
  const [i, o] = MTOK[res.model] || MTOK[model] || [4, 20];
  const input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) * 1.25 + (u.cache_read_input_tokens || 0) * 0.1;
  const searches = u.server_tool_use?.web_search_requests || 0;
  logUsage({ provider: "anthropic", model: `anthropic:${res.model || model}`, kind: "text", units: (u.input_tokens || 0) + (u.output_tokens || 0), cost: (input * i + (u.output_tokens || 0) * o) / 1e6 + searches * 0.01 });
  return res;
}

function client() {
  const k = getConfig().keys.anthropic;
  // With no key in Settings, the SDK falls back to ANTHROPIC_API_KEY or an `ant auth login` profile.
  return k ? new Anthropic({ apiKey: k }) : new Anthropic();
}

// Models that support the server-side refusal fallback.
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-fable-5-1", "claude-opus-5"]);

/**
 * One Messages API call. `messages` is Anthropic.MessageParam[]; returns the full Message.
 * Thinking blocks in the reply must be sent back unchanged on later turns (callers keep response.content).
 */
export async function chat({ model = "claude-opus-5-5", system, messages, tools, effort, maxTokens = 16000 }) {
  const params = {
    model,
    max_tokens: maxTokens,
    messages,
    ...(system ? { system } : {}),
    ...(tools?.length ? { tools } : {}),
    ...(effort ? { output_config: { effort } } : {}),
  };
  try {
    if (FALLBACK_MODELS.has(model)) {
      // If Claude's safety classifier declines, the API re-runs on a fallback model in the same call.
      return track(model, await client().beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }));
    }
    return track(model, await client().messages.create(params));
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) throw new Error("Claude: invalid or missing Anthropic API key (Settings → Connections).");
    if (error instanceof Anthropic.RateLimitError) throw new Error("Claude: rate limited, try again in a moment.");
    if (error instanceof Anthropic.BadRequestError) throw new Error(`Claude: bad request - ${error.message}`);
    if (error instanceof Anthropic.APIError) throw new Error(`Claude API error ${error.status ?? ""}: ${error.message}`);
    if (/authentication method|API_KEY/i.test(error?.message || "")) throw new Error("No Anthropic (Claude) API key set. Add it in Settings → Connections.");
    throw error;
  }
}

export function textOf(message) {
  if (message.stop_reason === "refusal") {
    const why = message.stop_details?.explanation || message.stop_details?.category || "policy";
    throw new Error(`Claude declined this request (${why}). Try rephrasing.`);
  }
  return message.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

/** Simple text completion. media: [{mime, base64}] images are sent as vision input. */
export async function text({ model, system, prompt, media = [], effort }) {
  const content = [
    ...media
      .filter((m) => m.mime.startsWith("image/"))
      .map((m) => ({ type: "image", source: { type: "base64", media_type: m.mime, data: m.base64 } })),
    { type: "text", text: prompt },
  ];
  const msg = await chat({ model, system, effort, messages: [{ role: "user", content }] });
  return textOf(msg);
}
