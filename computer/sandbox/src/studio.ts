import * as fs from "node:fs";
import * as path from "node:path";
import { workspaceDir } from "./config.js";
import {
  generateImage,
  generateTake,
  renderConcat,
  saveGenerated,
  type RenderEntry,
  type VideoRequest,
} from "./media.js";

export interface StudioElement {
  id: string;
  type: string;
  name: string;
  look?: string;
  voice?: string;
  refs: string[];
  token: string;
}

export interface StudioScene {
  id: string;
  storyId: string;
  title: string;
  description?: string;
  location?: string;
  cast: string[];
  duration: number;
  ratio: string;
  prompt: string;
  promptStatus: string;
  order: number;
}

export interface StudioTake {
  id: string;
  sceneId: string;
  takeNo: number;
  status: string;
  videoPath?: string;
  selected: boolean;
}

export interface StudioSnapshot {
  project: {
    id: string;
    userId?: string;
    name: string;
    logline?: string;
    genre?: string;
    style?: string;
    aspectRatio: string;
    resolution: string;
  };
  stories: Array<{ id: string; title: string; summary?: string; order: number }>;
  scenes: StudioScene[];
  elements: StudioElement[];
  takes?: StudioTake[];
  creditCents?: number;
}

let current: StudioSnapshot | undefined;

function contextFile(): string {
  return path.join(workspaceDir, ".narok", "project.json");
}

export function setStudio(snapshot: StudioSnapshot): void {
  current = snapshot;
  fs.mkdirSync(path.dirname(contextFile()), { recursive: true });
  fs.writeFileSync(contextFile(), `${JSON.stringify(snapshot, null, 2)}\n`);
}

export function studio(): StudioSnapshot | undefined {
  if (current) return current;
  try {
    current = JSON.parse(fs.readFileSync(contextFile(), "utf8")) as StudioSnapshot;
  } catch {
    current = undefined;
  }
  return current;
}

export type PendingOpKind =
  | "project.update"
  | "elements.create"
  | "elements.update"
  | "scenes.create"
  | "scenes.update"
  | "scenes.updateBatch"
  | "scenes.delete"
  | "scenes.reorder"
  | "plan.create"
  | "references.generate"
  | "takes.generate"
  | "cut.render";

export interface PendingOp {
  kind: PendingOpKind;
  payload: Record<string, unknown>;
}

function pendingFile(): string {
  return path.join(workspaceDir, ".narok", "pending-ops.json");
}

export function pendingOps(): PendingOp[] {
  try {
    return JSON.parse(fs.readFileSync(pendingFile(), "utf8")) as PendingOp[];
  } catch {
    return [];
  }
}

export function clearPendingOps(): void {
  fs.mkdirSync(path.dirname(pendingFile()), { recursive: true });
  fs.writeFileSync(pendingFile(), "[]\n");
}

function writePending(ops: PendingOp[]): void {
  fs.mkdirSync(path.dirname(pendingFile()), { recursive: true });
  fs.writeFileSync(pendingFile(), `${JSON.stringify(ops, null, 2)}\n`);
}

function applyLocalOp(kind: PendingOpKind, payload: Record<string, unknown>): void {
  const snap = studio();
  if (!snap) return;
  if (kind === "project.update") {
    for (const key of ["name", "logline", "genre", "style"] as const) {
      if (payload[key] !== undefined) snap.project[key] = String(payload[key]);
    }
  }
  if (kind === "elements.create") {
    snap.elements.push({
      id: String(payload.id ?? `elm_local_${Date.now()}`),
      type: String(payload.type ?? "character"),
      name: String(payload.name ?? "element"),
      look: payload.look ? String(payload.look) : undefined,
      voice: payload.voice ? String(payload.voice) : undefined,
      refs: [],
      token: String(payload.token ?? "element"),
    });
  }
  if (kind === "elements.update") {
    const element = snap.elements.find((row) => row.id === payload.id);
    if (element) {
      for (const key of ["name", "look", "voice"] as const) {
        if (payload[key] !== undefined) element[key] = String(payload[key]);
      }
    }
  }
  if (kind === "scenes.create") {
    snap.scenes.push({
      id: String(payload.id ?? `scn_local_${Date.now()}`),
      storyId: String(payload.storyId ?? snap.stories[0]?.id ?? ""),
      title: String(payload.title ?? "Scene"),
      description: payload.description ? String(payload.description) : undefined,
      location: payload.location ? String(payload.location) : undefined,
      cast: Array.isArray(payload.cast) ? payload.cast.map(String) : [],
      duration: Number(payload.duration ?? 4),
      ratio: String(payload.ratio ?? "16:9"),
      prompt: String(payload.prompt ?? ""),
      promptStatus: "draft",
      order: snap.scenes.length,
    });
  }
  if (kind === "scenes.update") {
    patchLocalScene(snap, payload);
  }
  if (kind === "scenes.updateBatch" && Array.isArray(payload.scenes)) {
    for (const row of payload.scenes) {
      if (row && typeof row === "object") patchLocalScene(snap, row as Record<string, unknown>);
    }
  }
  if (kind === "scenes.delete" && Array.isArray(payload.sceneIds)) {
    const ids = new Set(payload.sceneIds.map(String));
    snap.scenes = snap.scenes.filter((scene) => !ids.has(scene.id));
    snap.takes = (snap.takes ?? []).filter((take) => !ids.has(take.sceneId));
    snap.scenes.sort((a, b) => a.order - b.order);
    snap.scenes.forEach((scene, index) => {
      scene.order = index;
    });
  }
  if (kind === "scenes.reorder" && Array.isArray(payload.sceneIds)) {
    const order = payload.sceneIds.map(String);
    for (const scene of snap.scenes) {
      const index = order.indexOf(scene.id);
      if (index >= 0) {
        scene.order = index;
      }
    }
    snap.scenes.sort((a, b) => a.order - b.order);
  }
}

function patchLocalScene(snap: StudioSnapshot, payload: Record<string, unknown>): void {
  const scene = snap.scenes.find((row) => row.id === payload.id);
  if (!scene) return;
  for (const key of ["title", "description", "location", "prompt"] as const) {
    if (payload[key] !== undefined) {
      if (key === "prompt" && payload[key] !== scene.prompt) scene.promptStatus = "draft";
      scene[key] = String(payload[key]);
    }
  }
  for (const key of ["duration"] as const) {
    if (payload[key] !== undefined) scene[key] = Number(payload[key]);
  }
  if (payload.ratio !== undefined) scene.ratio = String(payload.ratio);
  if (Array.isArray(payload.cast)) scene.cast = payload.cast.map(String);
}

/** Queue a studio mutation for the server to apply on the next sync; apply locally too. */
export function queueStudioOp(kind: PendingOpKind, payload: Record<string, unknown>): void {
  const ops = pendingOps();
  ops.push({ kind, payload });
  writePending(ops);
  applyLocalOp(kind, payload);
}

export type StudioReadAction = "project.get" | "elements.list" | "scenes.list";

export function studioView(action: StudioReadAction): unknown {
  const snap = studio();
  if (!snap) return null;
  if (action === "project.get") return snap.project;
  if (action === "elements.list") return snap.elements;
  if (action === "scenes.list") return snap.scenes;
  return null;
}

export function skillsDir(): string {
  return path.join(workspaceDir, "skills");
}

/** Skill packs can also arrive as hot-plugged template disks under this root. */
export function mountedSkillsDir(): string {
  return "/srv/computer/skills";
}

/** Skills baked into the image, safe from the workspace disk mount. */
export function bakedSkillsDir(): string {
  return "/srv/computer/baked-skills";
}

function skillPackDirs(): string[] {
  const dirs: string[] = [];
  for (const root of [skillsDir(), mountedSkillsDir(), bakedSkillsDir()]) {
    try {
      for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (entry.isDirectory()) dirs.push(path.join(root, entry.name));
      }
    } catch {
      // root not present yet
    }
  }
  return dirs;
}

export function listSkills(): string[] {
  return skillPackDirs()
    .flatMap((dir) => {
      try {
        return fs.readdirSync(dir).filter((file) => file.endsWith(".md")).map((file) => `${path.basename(dir)}/${file.replace(/\.md$/, "")}`);
      } catch {
        return [] as string[];
      }
    })
    .sort();
}

export interface SkillText {
  name: string;
  file: string;
  text: string;
}

/** Skill pack contents, read live so hot-plugged disks appear without a restart. */
export function readSkills(maxChars = 200_000): SkillText[] {
  const out: SkillText[] = [];
  for (const dir of skillPackDirs()) {
    const pack = path.basename(dir);
    try {
      for (const file of fs.readdirSync(dir).filter((entry) => entry.endsWith(".md")).sort()) {
        const text = fs.readFileSync(path.join(dir, file), "utf8").slice(0, maxChars);
        out.push({ name: `${pack}/${file.replace(/\.md$/, "")}`, file: path.join(dir, file), text });
      }
    } catch {
      // unreadable pack
    }
  }
  return out;
}

/** One-line hints instead of pasting whole skill packs into every prompt. */
export function skillIndex(hintChars = 180): string[] {
  return readSkills(hintChars).map((skill) => {
    const hint = skill.text.replace(/\s+/g, " ").trim().slice(0, hintChars);
    return `${skill.name} (${skill.file}) — ${hint}`;
  });
}

export function systemBrief(): string {
  const snapshot = studio();
  if (!snapshot) return "";
  const lines = [
    `Active project: ${snapshot.project.name}`,
    snapshot.project.logline ? `Logline: ${snapshot.project.logline}` : "",
    snapshot.project.style ? `Style: ${snapshot.project.style}` : "",
    `Format: ${snapshot.project.aspectRatio} ${snapshot.project.resolution}`,
    `Stories: ${snapshot.stories.map((story) => story.title).join(", ") || "none"}`,
    `Elements: ${snapshot.elements.map((element) => `${element.token} (${element.type})`).join(", ") || "none"}`,
    `Scenes: ${snapshot.scenes.length}`,
    `Skills: ${listSkills().join(", ") || "none"}`,
    `Skill index (use read_file on the full path when a task needs it): ${skillIndex().join(" | ") || "none"}`,
  ].filter(Boolean);
  return `\n\n${lines.join("\n")}`;
}

export interface ElementRefResult {
  path: string;
  url: string;
}

export async function createElementRef(input: {
  prompt: string;
  refs?: string[];
  size?: string;
  elementId?: string;
}): Promise<ElementRefResult> {
  const image = await generateImage({ prompt: input.prompt, refs: input.refs, size: input.size });
  const stem = `elm-${input.elementId ?? Date.now()}`;
  const relative = saveGenerated(image.data, image.format, stem);
  return { path: relative, url: `/files/${relative}` };
}

export interface TakeResultPayload {
  jobId: string;
  path: string;
  url: string;
  duration: number;
  ratio: string;
  resolution: string;
}

export async function createTake(input: {
  sceneId: string;
  takeId?: string;
  prompt: string;
  references?: string[];
  duration?: number;
  ratio?: string;
  resolution?: string;
}): Promise<TakeResultPayload> {
  const request: VideoRequest = {
    prompt: input.prompt,
    references: input.references ?? [],
    duration: input.duration,
    ratio: input.ratio,
    resolution: input.resolution,
  };
  const relative = path.posix.join("generated", "takes", `${input.sceneId}-${input.takeId ?? Date.now()}.mp4`);
  const result = await generateTake(request, path.join(workspaceDir, relative));
  return {
    jobId: result.jobId,
    path: relative,
    url: `/files/${relative}`,
    duration: request.duration ?? 4,
    ratio: request.ratio ?? "16:9",
    resolution: request.resolution ?? "720p",
  };
}

export interface RenderPayload {
  path: string;
  url: string;
  check?: string;
}

export async function renderEntries(entries: RenderEntry[], output: string): Promise<RenderPayload> {
  const relative = output.startsWith("/files/") ? output.slice("/files/".length) : output;
  const result = await renderConcat(entries, relative, true);
  return { path: result.path, url: `/files/${result.path}`, check: result.check };
}
