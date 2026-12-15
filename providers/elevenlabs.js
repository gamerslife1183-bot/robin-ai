// ElevenLabs voices (TTS).
import { key, fetchJson } from "../lib/util.js";

const auth = () => ({ "xi-api-key": key("elevenlabs") });

export async function tts({ model = "eleven_multilingual_v2", voice, text }) {
  if (!voice || voice.length < 10) throw new Error("ElevenLabs needs a voice id. Pick one in the voice list (Settings → Defaults → Voice).");
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { ...auth(), "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: model }),
  });
  if (!res.ok) throw new Error(`ElevenLabs failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return { buffer: Buffer.from(await res.arrayBuffer()), mime: "audio/mpeg" };
}

export async function voices() {
  const res = await fetchJson("https://api.elevenlabs.io/v1/voices", { headers: auth() }, "ElevenLabs voices");
  return (res.voices || []).map((v) => ({ id: v.voice_id, name: v.name, labels: v.labels, preview: v.preview_url }));
}

export async function test() {
  const v = await voices();
  return `OK - ${v.length} voices`;
}

export async function sfx({ text, seconds }) {
  const res = await fetch("https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128", {
    method: "POST",
    headers: { ...auth(), "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text, ...(seconds ? { duration_seconds: Math.min(30, Math.max(0.5, seconds)) } : {}), prompt_influence: 0.4 }),
  });
  if (!res.ok) throw new Error(`ElevenLabs sound effects failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return { buffer: Buffer.from(await res.arrayBuffer()), mime: "audio/mpeg" };
}

export async function music({ prompt, seconds = 30 }) {
  const res = await fetch("https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128", {
    method: "POST",
    headers: { ...auth(), "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ prompt, music_length_ms: Math.round(Math.min(300, Math.max(10, seconds)) * 1000) }),
  });
  if (!res.ok) throw new Error(`ElevenLabs music failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return { buffer: Buffer.from(await res.arrayBuffer()), mime: "audio/mpeg" };
}

// Voice changer: re-speak a recording in another voice, keeping timing and emotion.
export async function speechToSpeech({ audio, voice, model = "eleven_multilingual_sts_v2" }) {
  if (!voice) throw new Error("Pick an ElevenLabs voice id for the voice changer (Settings → Defaults → Voice, or type one).");
  const form = new FormData();
  form.append("model_id", model);
  form.append("audio", new Blob([Buffer.from(audio.base64, "base64")], { type: audio.mime }), audio.file || "audio.mp3");
  const res = await fetch(`https://api.elevenlabs.io/v1/speech-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, { method: "POST", headers: auth(), body: form });
  if (!res.ok) throw new Error(`ElevenLabs voice changer failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return { buffer: Buffer.from(await res.arrayBuffer()), mime: "audio/mpeg" };
}
