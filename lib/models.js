// Model catalogue. Every id is "provider:model". Any model a provider serves can also be
// typed in as a custom id in the UI (e.g. "fal:fal-ai/some-new-model" or "replicate:owner/name").

export const MODELS = {
  llm: [
    { id: "anthropic:claude-opus-5-5", name: "Claude Opus 5.5", provider: "anthropic", note: "Best scripts, agent brain" },
    { id: "anthropic:claude-sonnet-5-5", name: "Claude Sonnet 5.5", provider: "anthropic", note: "Fast + smart" },
    { id: "anthropic:claude-haiku-5-5", name: "Claude Haiku 5.5", provider: "anthropic", note: "Cheapest Claude" },
    { id: "google:gemini-2.5-pro", name: "Gemini 2.5 Pro", provider: "google" },
    { id: "google:gemini-2.5-flash", name: "Gemini 2.5 Flash", provider: "google" },
    { id: "openai:gpt-5", name: "GPT-5", provider: "openai" },
    { id: "openai:gpt-4.1", name: "GPT-4.1", provider: "openai" },
    { id: "local:ollama", name: "Local LLM (Ollama)", provider: "local", note: "Runs on your PC" },
  ],
  image: [
    { id: "google:gemini-2.5-flash-image", name: "Nano Banana (Gemini 2.5 Flash Image)", provider: "google", refs: true, edit: true, note: "Best for UGC, product + actor refs" },
    { id: "google:gemini-3-pro-image-preview", name: "Nano Banana Pro (Gemini 3 Pro Image)", provider: "google", refs: true, edit: true },
    { id: "google:imagen-4.0-generate-001", name: "Imagen 4", provider: "google" },
    { id: "google:imagen-4.0-ultra-generate-001", name: "Imagen 4 Ultra", provider: "google" },
    { id: "openai:gpt-image-1", name: "GPT Image 1", provider: "openai", refs: true, edit: true },
    { id: "fal:fal-ai/flux-pro/v1.1-ultra", name: "FLUX 1.1 Pro Ultra (fal)", provider: "fal" },
    { id: "fal:fal-ai/bytedance/seedream/v4/text-to-image", name: "Seedream 4 (fal)", provider: "fal", editEndpoint: "fal-ai/bytedance/seedream/v4/edit" },
    { id: "fal:fal-ai/flux-pro/kontext", name: "FLUX Kontext Pro (fal)", provider: "fal", refs: true, edit: true },
    { id: "replicate:black-forest-labs/flux-1.1-pro", name: "FLUX 1.1 Pro (Replicate)", provider: "replicate" },
    { id: "local:a1111", name: "Stable Diffusion (A1111 / Forge, local)", provider: "local" },
    { id: "local:comfyui", name: "ComfyUI (local · Z-Image, SDXL or your workflow)", provider: "local" },
  ],
  video: [
    { id: "google:veo-3.1-generate-preview", name: "Veo 3.1 (with audio)", provider: "google", i2v: true, audio: true, durations: [8], note: "Talking UGC with voice" },
    { id: "google:veo-3.1-fast-generate-preview", name: "Veo 3.1 Fast (with audio)", provider: "google", i2v: true, audio: true, durations: [8] },
    { id: "google:veo-3.0-generate-001", name: "Veo 3", provider: "google", i2v: true, audio: true, durations: [8] },
    { id: "google:veo-3.0-fast-generate-001", name: "Veo 3 Fast", provider: "google", i2v: true, audio: true, durations: [8] },
    { id: "openai:sora-2", name: "Sora 2 (with audio)", provider: "openai", i2v: true, audio: true, durations: [4, 8, 12] },
    { id: "openai:sora-2-pro", name: "Sora 2 Pro", provider: "openai", i2v: true, audio: true, durations: [4, 8, 12] },
    { id: "fal:kling-2.1-master", name: "Kling 2.1 Master (fal)", provider: "fal", i2v: true, durations: [5, 10], t2v: "fal-ai/kling-video/v2.1/master/text-to-video", i2vEndpoint: "fal-ai/kling-video/v2.1/master/image-to-video" },
    { id: "fal:seedance-1-pro", name: "Seedance 1 Pro (fal)", provider: "fal", i2v: true, durations: [5, 10], t2v: "fal-ai/bytedance/seedance/v1/pro/text-to-video", i2vEndpoint: "fal-ai/bytedance/seedance/v1/pro/image-to-video" },
    { id: "fal:wan-2.2", name: "Wan 2.2 (fal)", provider: "fal", i2v: true, durations: [5], t2v: "fal-ai/wan/v2.2-a14b/text-to-video", i2vEndpoint: "fal-ai/wan/v2.2-a14b/image-to-video" },
    { id: "fal:hailuo-02", name: "MiniMax Hailuo 02 (fal)", provider: "fal", i2v: true, durations: [6, 10], t2v: "fal-ai/minimax/hailuo-02/standard/text-to-video", i2vEndpoint: "fal-ai/minimax/hailuo-02/standard/image-to-video" },
    { id: "replicate:kwaivgi/kling-v2.1", name: "Kling 2.1 (Replicate)", provider: "replicate", i2v: true, durations: [5, 10] },
  ],
  tts: [
    { id: "openai:gpt-4o-mini-tts", name: "OpenAI TTS (gpt-4o-mini-tts)", provider: "openai", voices: ["alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"] },
    { id: "elevenlabs:eleven_multilingual_v2", name: "ElevenLabs Multilingual v2", provider: "elevenlabs", note: "Pick voice id in Settings" },
    { id: "elevenlabs:eleven_v3", name: "ElevenLabs v3 (emotion tags)", provider: "elevenlabs" },
  ],
  lipsync: [
    { id: "fal:fal-ai/kling-video/v1/pro/ai-avatar", name: "Kling AI Avatar (image + audio → talking video)", provider: "fal", input: "image" },
    { id: "fal:fal-ai/sync-lipsync/v2", name: "Sync Lipsync 2 (video + audio)", provider: "fal", input: "video" },
    { id: "fal:fal-ai/bytedance/omnihuman", name: "OmniHuman (expressive full-body actor)", provider: "fal", input: "image" },
    { id: "fal:fal-ai/infinitalk", name: "InfiniTalk (long talking videos)", provider: "fal", input: "image" },
    { id: "fal:veed/fabric-1.0", name: "Fabric 1.0 (fast talking photo)", provider: "fal", input: "image" },
  ],
};

export function splitModel(id = "") {
  const i = id.indexOf(":");
  if (i < 0) return { provider: id, model: "" };
  return { provider: id.slice(0, i), model: id.slice(i + 1) };
}

export function findModel(kind, id) {
  return (MODELS[kind] || []).find((m) => m.id === id) || null;
}
