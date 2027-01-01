import * as fs from "node:fs";
import * as path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { liveKey, workspaceDir } from "./config.js";

const execFileAsync = promisify(execFile);

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
export type Sleep = (ms: number) => Promise<void>;

export interface MediaDeps {
  fetchImpl?: FetchLike;
  sleep?: Sleep;
}

export class MediaError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "MediaError";
  }
}

function apiBase(): string {
  return (process.env.META_API_URL ?? "https://api.meta.ai/v1").replace(/\/+$/, "");
}

function imageModel(): string {
  return process.env.MUSE_IMAGE_MODEL ?? "muse-image-2.0";
}

function videoModel(): string {
  return process.env.MUSE_VIDEO_MODEL ?? "muse-video-2.0";
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function requireKey(name: string): string {
  const value = liveKey(name);
  if (!value) throw new MediaError(401, `missing ${name}`);
  return value;
}

function mimeFor(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return "image/jpeg";
}

async function toDataUrl(ref: string, fetchImpl: FetchLike): Promise<string> {
  if (ref.startsWith("data:")) return ref;
  if (/^https?:\/\//.test(ref)) {
    const response = await fetchImpl(ref);
    if (!response.ok) throw new MediaError(response.status, `reference fetch failed: ${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    return `data:${mimeFor(ref)};base64,${buffer.toString("base64")}`;
  }
  const full = path.isAbsolute(ref) ? ref : path.join(workspaceDir, ref);
  const buffer = await fs.promises.readFile(full);
  return `data:${mimeFor(full)};base64,${buffer.toString("base64")}`;
}

interface ImageResponse {
  data?: Array<{ b64_json?: string; url?: string }>;
  output_format?: string;
  error?: { message?: string };
}

async function postImages(
  fetchImpl: FetchLike,
  endpoint: string,
  body: Record<string, unknown>,
): Promise<{ b64: string[]; format: string }> {
  const response = await fetchImpl(`${apiBase()}/images${endpoint}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${requireKey("PROVIDER_API_KEY")}` },
    body: JSON.stringify({ model: imageModel(), ...body }),
  });
  if (!response.ok) {
    throw new MediaError(response.status, `Muse Image HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
  const data = (await response.json()) as ImageResponse;
  if (data.error) throw new MediaError(422, `Muse Image: ${data.error.message ?? "unknown error"}`);
  const b64: string[] = [];
  for (const item of data.data ?? []) {
    if (item.b64_json) {
      b64.push(item.b64_json);
    } else if (item.url) {
      const image = await fetchImpl(item.url);
      if (!image.ok) throw new MediaError(image.status, `signed image fetch failed: ${image.status}`);
      b64.push(Buffer.from(await image.arrayBuffer()).toString("base64"));
    }
  }
  if (b64.length === 0) throw new MediaError(422, "Muse Image returned no images");
  return { b64, format: data.output_format ?? "png" };
}

export interface GenerateImageInput {
  prompt: string;
  size?: string;
  /** Local workspace paths, http(s) URLs or data URLs; first entry edits that image. */
  refs?: string[];
}

export interface GeneratedImage {
  data: string;
  format: string;
}

/** Muse Image generate (no refs) or edit (first ref as source image). */
export async function generateImage(input: GenerateImageInput, deps: MediaDeps = {}): Promise<GeneratedImage> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  if (input.refs?.length) {
    const source = await toDataUrl(input.refs[0], fetchImpl);
    const { b64, format } = await postImages(fetchImpl, "/edits", {
      prompt: input.prompt,
      images: [{ image_url: source }],
      n: 1,
      reasoning_strength: "low",
    });
    return { data: b64[0], format };
  }
  const { b64, format } = await postImages(fetchImpl, "/generations", {
    prompt: input.prompt,
    n: 1,
    size: input.size ?? "1024x1024",
    output_format: "png",
    reasoning_strength: "low",
  });
  return { data: b64[0], format };
}

export function saveGenerated(data: string, format: string, stem: string): string {
  const ext = format === "jpeg" ? "jpg" : format || "png";
  const relative = path.posix.join("generated", `${stem}.${ext}`);
  const full = path.join(workspaceDir, relative);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, Buffer.from(data, "base64"));
  return relative;
}

function clampDuration(duration: number): number {
  return Math.max(4, Math.min(30, Math.round(duration)));
}

export interface VideoRequest {
  prompt: string;
  references?: string[];
  duration?: number;
  ratio?: string;
  resolution?: string;
}

interface VideoJob {
  id: string;
  status: string;
  progress?: number;
  error?: { code?: string; message?: string; retryable?: boolean };
}

export async function submitVideo(request: VideoRequest, deps: MediaDeps = {}): Promise<VideoJob> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const referenceImages: Array<{ image_url: string }> = [];
  for (const ref of request.references ?? []) {
    referenceImages.push({ image_url: await toDataUrl(ref, fetchImpl) });
  }
  const response = await fetchImpl(`${apiBase()}/videos`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${requireKey("MODEL_API_KEY")}` },
    body: JSON.stringify({
      model: videoModel(),
      prompt: request.prompt,
      reference_images: referenceImages.slice(0, 20),
      duration: clampDuration(request.duration ?? 4),
      ratio: request.ratio ?? "16:9",
      resolution: request.resolution ?? "720p",
    }),
  });
  if (!response.ok) {
    throw new MediaError(response.status, `Muse Video HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
  return (await response.json()) as VideoJob;
}

export async function pollVideo(
  id: string,
  deps: MediaDeps & { intervalMs?: number; timeoutMs?: number } = {},
): Promise<VideoJob> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? defaultSleep;
  const interval = deps.intervalMs ?? 10_000;
  const deadline = Date.now() + (deps.timeoutMs ?? 6 * 60_000);
  let netErrors = 0;
  for (;;) {
    await sleep(interval);
    if (Date.now() > deadline) throw new MediaError(504, `video ${id} timed out`);
    let response: Response;
    try {
      response = await fetchImpl(`${apiBase()}/videos/${id}`, {
        headers: { authorization: `Bearer ${requireKey("MODEL_API_KEY")}` },
      });
    } catch (error) {
      netErrors += 1;
      if (netErrors > 20) throw new MediaError(502, `video ${id} polling failed ${netErrors}x`);
      await sleep(Math.min(60_000, 5000 * netErrors));
      continue;
    }
    if (response.status === 429) {
      await sleep(30_000);
      continue;
    }
    const job = (await response.json().catch(() => ({}))) as VideoJob;
    netErrors = 0;
    if (job.status === "completed" || job.status === "failed") {
      if (job.status !== "completed") {
        throw new MediaError(422, `video ${id} failed: ${job.error?.message ?? job.error?.code ?? "unknown"}`);
      }
      return job;
    }
  }
}

export async function downloadVideo(id: string, outPath: string, deps: MediaDeps = {}): Promise<string> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const response = await fetchImpl(`${apiBase()}/videos/${id}/content`, {
    headers: { authorization: `Bearer ${requireKey("MODEL_API_KEY")}` },
  });
  if (!response.ok) throw new MediaError(response.status, `video content HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, buffer);
  return outPath;
}

export interface TakeResult {
  jobId: string;
  path: string;
}

/** Submit, poll and download one take into the sandbox workspace. */
export async function generateTake(
  request: VideoRequest,
  outPath: string,
  deps: MediaDeps = {},
): Promise<TakeResult> {
  const job = await submitVideo(request, deps);
  if (!job.id) throw new MediaError(422, "Muse Video did not return an id");
  await pollVideo(job.id, deps);
  await downloadVideo(job.id, outPath, deps);
  return { jobId: job.id, path: outPath };
}

export interface RenderEntry {
  /** Workspace-relative or absolute media path. */
  path: string;
  in?: number;
  out?: number;
}

export interface RenderResult {
  path: string;
  check?: string;
}

/** Join entries in order via ffmpeg-skill (falls back to stream-copy concat), optionally QA-check the result. */
export async function renderConcat(entries: RenderEntry[], outputPath: string, qa = false): Promise<RenderResult> {
  if (entries.length === 0) throw new MediaError(400, "no entries to render");
  const specs: string[] = [];
  const lines: string[] = [];
  for (const entry of entries) {
    const full = path.isAbsolute(entry.path) ? entry.path : path.join(workspaceDir, entry.path);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      throw new MediaError(400, `missing media for render: ${entry.path || full}`);
    }
    if (entry.in !== undefined || entry.out !== undefined) {
      const from = entry.in ?? 0;
      specs.push(entry.out !== undefined ? `${full}@${from}-${entry.out}` : `${full}@${from}-`);
    } else {
      specs.push(full);
    }
    lines.push(`file '${full.replace(/'/g, "'\\''")}'`);
    if (entry.in !== undefined) lines.push(`inpoint ${entry.in}`);
    if (entry.out !== undefined) lines.push(`outpoint ${entry.out}`);
  }
  const full = path.isAbsolute(outputPath) ? outputPath : path.join(workspaceDir, outputPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });

  let rendered = false;
  try {
    await execFileAsync("ffmpeg-skill", ["edit", ...specs, "-o", full], { timeout: 10 * 60_000 });
    rendered = true;
  } catch {
    rendered = false;
  }
  if (!rendered) {
    const concatPath = path.join(workspaceDir, ".narok", `concat-${Date.now()}.txt`);
    fs.mkdirSync(path.dirname(concatPath), { recursive: true });
    fs.writeFileSync(concatPath, `${lines.join("\n")}\n`);
    const concatArgs = ["-y", "-f", "concat", "-safe", "0", "-i", concatPath];
    try {
      await execFileAsync("ffmpeg", [...concatArgs, "-c", "copy", full], { timeout: 10 * 60_000 });
    } catch (copyError) {
      try {
        await execFileAsync(
          "ffmpeg",
          [
            ...concatArgs,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
            full,
          ],
          { timeout: 10 * 60_000 },
        );
      } catch (encodeError) {
        const detail = [copyError, encodeError]
          .map((error) => (error instanceof Error ? error.message : String(error)))
          .join("\n")
          .slice(-4000);
        throw new MediaError(500, `ffmpeg concat failed:\n${detail}`);
      }
    }
  }

  let check: string | undefined;
  if (qa) {
    try {
      const result = await execFileAsync("ffmpeg-skill", ["check", full, "--json"], { timeout: 2 * 60_000 });
      check = (result.stdout || result.stderr || "ok").trim().slice(0, 4000);
    } catch (error) {
      const output = error instanceof Error ? error.message : String(error);
      check = `check failed: ${output.slice(0, 500)}`;
    }
  }
  return { path: outputPath, check };
}
