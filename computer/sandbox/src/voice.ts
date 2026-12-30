import { liveKey } from "./config.js";

export class VoiceError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "VoiceError";
  }
}

function textToSpeechUrl(voiceId: string): string {
  return `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`;
}

export async function textToSpeech(text: string, voiceId?: string, modelId = "eleven_multilingual_v2"): Promise<Buffer> {
  const key = liveKey("ELEVENLABS_API_KEY");
  if (!key) throw new VoiceError(503, "no ElevenLabs key");

  let response: Response;
  try {
    response = await fetch(textToSpeechUrl(voiceId ?? "21m00Tcm4TlvDq8ikWAM"), {
      method: "POST",
      headers: { "xi-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ text, model_id: modelId }),
    });
  } catch (error) {
    throw new VoiceError(502, `text-to-speech unreachable: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 200);
    throw new VoiceError(response.status === 429 ? 429 : 502, `text-to-speech error ${response.status}: ${detail}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

const ASR_URL = "https://api.meta.ai/v1/asr/transcribe";
const ASR_MODEL = "muse-voice-transcribe-1.0";
const MAX_BYTES = 6 * 1024 * 1024;

function isWav(bytes: Buffer): boolean {
  return bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WAVE";
}

export async function transcribeWav(wav: Buffer): Promise<{ transcript: string; audioDurationMs: number }> {
  if (wav.length === 0) throw new VoiceError(400, "empty audio body");
  if (wav.length > MAX_BYTES) throw new VoiceError(413, "audio too long (max ~2 minutes)");
  if (!isWav(wav)) throw new VoiceError(400, "body must be a WAV file (audio/wav)");

  const key = liveKey("META_API_KEY") || liveKey("PROVIDER_API_KEY");
  if (!key) throw new VoiceError(503, "no speech key");

  const form = new FormData();
  form.append(
    "request",
    new Blob([JSON.stringify({ mode: "PUSH_TO_TALK", model: ASR_MODEL, audioEncoding: "WAV" })], {
      type: "application/json",
    }),
    "request.json",
  );
  form.append("audio", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "audio.wav");

  let response: Response;
  try {
    response = await fetch(ASR_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${key}` },
      body: form,
    });
  } catch (error) {
    throw new VoiceError(502, `speech service unreachable: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 200);
    throw new VoiceError(response.status === 429 ? 429 : 502, `speech service error ${response.status}: ${detail}`);
  }
  const data = (await response.json()) as { transcript?: string; audioDurationMs?: number };
  return { transcript: data.transcript ?? "", audioDurationMs: data.audioDurationMs ?? 0 };
}
